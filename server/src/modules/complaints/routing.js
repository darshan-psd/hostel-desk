import { pool } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * Department routing rules.
 *   - Each category maps to a responsible department (complaint_categories.department_id),
 *     so Food and Laundry complaints go to their own departments, not to maintenance.
 *   - A department may name a default supervisor; new and reopened complaints are routed to them.
 *   - A supervisor with department scopes may only supervise complaints of those departments.
 */

export async function requireActiveDepartment(departmentId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, name, kind, is_maintenance, default_supervisor_id FROM departments WHERE id = $1 AND is_active AND deleted_at IS NULL',
    [departmentId],
  );
  if (!rows[0]) throw ApiError.validation('Choose an active department.', { departmentId: 'Choose an active department' });
  return rows[0];
}

async function findActiveSupervisor(userId, db) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name,
            ARRAY(SELECT department_id FROM management_department_scopes s WHERE s.user_id = u.id) AS department_ids
       FROM users u JOIN management_staff m ON m.user_id = u.id
      WHERE u.id = $1 AND m.role = 'supervisor' AND u.is_active AND u.deleted_at IS NULL`,
    [userId],
  );
  return rows[0] ?? null;
}

const covers = (supervisor, departmentId) =>
  !departmentId || !supervisor.department_ids.length || supervisor.department_ids.includes(departmentId);

/** An active supervisor allowed to handle `departmentId`, or a 422. */
export async function requireSupervisorFor(supervisorId, departmentId, db = pool) {
  const supervisor = await findActiveSupervisor(supervisorId, db);
  if (!supervisor) throw ApiError.validation('Choose an active supervisor.', { supervisorId: 'Choose an active supervisor' });
  if (!covers(supervisor, departmentId)) {
    throw ApiError.validation('That supervisor does not cover this department.', {
      supervisorId: 'Choose a supervisor who covers this complaint’s department',
    });
  }
  return supervisor;
}

/** The department's default supervisor if they are active and cover it, else null. */
export async function defaultSupervisorFor(department, db = pool) {
  if (!department?.default_supervisor_id) return null;
  const supervisor = await findActiveSupervisor(department.default_supervisor_id, db);
  return supervisor && covers(supervisor, department.id) ? supervisor : null;
}

/** Department and supervisor for a new complaint in `category`. */
export async function routeNewComplaint(category, db = pool) {
  if (!category.department_id) return { departmentId: null, supervisorId: null };
  const { rows } = await db.query(
    'SELECT id, name, default_supervisor_id FROM departments WHERE id = $1 AND is_active AND deleted_at IS NULL',
    [category.department_id],
  );
  const department = rows[0];
  if (!department) return { departmentId: null, supervisorId: null };
  const supervisor = await defaultSupervisorFor(department, db);
  return { departmentId: department.id, departmentName: department.name, supervisorId: supervisor?.id ?? null };
}

/** The complaint's current supervisor if they are still active and cover `departmentId`, else null. */
export async function currentSupervisorFor(complaint, departmentId, db = pool) {
  if (!complaint.supervisor_id) return null;
  const current = await findActiveSupervisor(complaint.supervisor_id, db);
  return current && covers(current, departmentId) ? current : null;
}

/** Keep the current supervisor if still active and in scope; otherwise fall back to the department default. */
export async function supervisorForReopen(complaint, db = pool) {
  const current = await currentSupervisorFor(complaint, complaint.department_id, db);
  if (current) return current.id;
  if (!complaint.department_id) return null;
  const { rows } = await db.query('SELECT id, default_supervisor_id FROM departments WHERE id = $1', [complaint.department_id]);
  const fallback = await defaultSupervisorFor(rows[0], db);
  // No active supervisor: the complaint returns to management to be forwarded again.
  return fallback?.id ?? null;
}
