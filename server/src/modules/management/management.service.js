import { pool, withTransaction } from '../../config/db.js';
import { ACADEMIC_ROLES, ROLES, ROLE_LABELS } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { hashPassword } from '../../utils/password.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { generateTempPassword } from '../../utils/tokens.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';
import { revokeUserSessions } from '../auth/auth.repository.js';
import * as usersRepository from '../users/users.repository.js';

/**
 * Admin-managed accounts for the management roles: Admin (Hostel Coordinator),
 * Warden, Estate Manager and Supervisor, and for the outpass approvers (Mentor,
 * HOD, Dean; what they cover is set under Faculty Assignments). Staff and students keep their own
 * dedicated screens. There is no self-registration for any of these roles.
 *
 * Scope:
 *   - Warden: one or more hostels (or specific blocks) — required.
 *   - Estate Manager: optional departments / hostels (none = all).
 *   - Supervisor: departments they supervise (optional; none = any department).
 */
export const MANAGED_ROLES = [ROLES.ADMIN, ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR, ...ACADEMIC_ROLES];

const UNIQUE = {
  users_email_key: ['email', 'Another account already uses this email address'],
  management_staff_employee_code_key: ['employeeCode', 'This employee ID is already in use'],
  admins_admin_code_key: ['employeeCode', 'This admin ID is already in use'],
};

const SELECT = `
  SELECT u.id, u.role, u.full_name, u.email, u.mobile, u.is_active, u.must_change_password, u.last_login_at, u.created_at,
         COALESCE(m.employee_code, a.admin_code) AS employee_code,
         COALESCE(m.designation, a.designation) AS designation,
         COALESCE((SELECT json_agg(json_build_object('hostelId', s.hostel_id, 'hostelName', h.name, 'hostelCode', h.code,
                                                     'blockId', s.block_id, 'blockName', b.name) ORDER BY h.name, b.name)
                     FROM management_hostel_scopes s JOIN hostels h ON h.id = s.hostel_id LEFT JOIN blocks b ON b.id = s.block_id
                    WHERE s.user_id = u.id), '[]') AS hostel_scopes,
         COALESCE((SELECT json_agg(json_build_object('id', d.id, 'name', d.name) ORDER BY d.name)
                     FROM management_department_scopes ds JOIN departments d ON d.id = ds.department_id
                    WHERE ds.user_id = u.id), '[]') AS departments,
         (SELECT count(*) FROM complaints c WHERE c.supervisor_id = u.id AND c.deleted_at IS NULL
             AND c.status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled')) AS open_supervised
    FROM users u
    LEFT JOIN management_staff m ON m.user_id = u.id
    LEFT JOIN admins a ON a.user_id = u.id`;

function toDto(row) {
  return {
    id: row.id,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role],
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    employeeCode: row.employee_code,
    designation: row.designation,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    hostelScopes: row.hostel_scopes,
    departments: row.departments,
    openSupervised: row.open_supervised,
  };
}

const auditView = (dto) => ({
  fullName: dto.fullName,
  email: dto.email,
  mobile: dto.mobile,
  employeeCode: dto.employeeCode,
  designation: dto.designation,
  hostels: dto.hostelScopes.map((s) => `${s.hostelCode}${s.blockName ? `/${s.blockName}` : ''}`),
  departments: dto.departments.map((d) => d.name),
});

export async function listUsers(query) {
  const page = pagination(query, 20);
  const where = [`u.deleted_at IS NULL`, `u.role = ANY($1::text[])`];
  const params = [query.role ? [query.role] : MANAGED_ROLES];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(u.full_name ILIKE ${p} OR u.email ILIKE ${p} OR m.employee_code ILIKE ${p} OR a.admin_code ILIKE ${p})`);
  }
  if (query.status) where.push(`u.is_active = ${add(query.status === 'active')}`);
  if (query.hostelId) where.push(`EXISTS (SELECT 1 FROM management_hostel_scopes s WHERE s.user_id = u.id AND s.hostel_id = ${add(query.hostelId)})`);
  if (query.departmentId) {
    where.push(`EXISTS (SELECT 1 FROM management_department_scopes s WHERE s.user_id = u.id AND s.department_id = ${add(query.departmentId)})`);
  }
  const { rows } = await pool.query(
    `SELECT *, count(*) OVER () AS total_count FROM (${SELECT} WHERE ${where.join(' AND ')}) x
      ORDER BY is_active DESC, role, full_name
      LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return { items: rows.map(toDto), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

async function requireUser(userId, db = pool) {
  const { rows } = await db.query(`${SELECT} WHERE u.id = $1 AND u.deleted_at IS NULL AND u.role = ANY($2::text[])`, [userId, MANAGED_ROLES]);
  if (!rows[0]) throw ApiError.notFound('User not found.', 'USER_NOT_FOUND');
  return toDto(rows[0]);
}

export const getUser = (userId) => requireUser(userId);

async function validateScopes(role, { hostelScopes = [], departmentIds = [] }, db) {
  if (role === ROLES.WARDEN && !hostelScopes.length) {
    throw ApiError.validation('Assign at least one hostel.', { hostelScopes: 'A warden must be assigned at least one hostel or block' });
  }
  for (const scope of hostelScopes) {
    const { rowCount } = scope.blockId
      ? await db.query('SELECT 1 FROM blocks WHERE id = $1 AND hostel_id = $2 AND deleted_at IS NULL', [scope.blockId, scope.hostelId])
      : await db.query('SELECT 1 FROM hostels WHERE id = $1 AND deleted_at IS NULL', [scope.hostelId]);
    if (!rowCount) throw ApiError.validation('Choose valid hostels and blocks.', { hostelScopes: 'One of the hostels or blocks no longer exists' });
  }
  if (departmentIds.length) {
    const { rowCount } = await db.query('SELECT 1 FROM departments WHERE id = ANY($1::int[]) AND deleted_at IS NULL', [departmentIds]);
    if (rowCount !== new Set(departmentIds).size) {
      throw ApiError.validation('Choose valid departments.', { departmentIds: 'One of the departments no longer exists' });
    }
  }
}

async function replaceScopes(db, userId, role, { hostelScopes = [], departmentIds = [] }) {
  if (role === ROLES.ADMIN || ACADEMIC_ROLES.includes(role)) return;
  await db.query('DELETE FROM management_hostel_scopes WHERE user_id = $1', [userId]);
  await db.query('DELETE FROM management_department_scopes WHERE user_id = $1', [userId]);
  const seen = new Set();
  for (const scope of hostelScopes) {
    const key = `${scope.hostelId}:${scope.blockId ?? 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await db.query('INSERT INTO management_hostel_scopes (user_id, hostel_id, block_id) VALUES ($1, $2, $3)', [userId, scope.hostelId, scope.blockId ?? null]);
  }
  for (const departmentId of new Set(departmentIds)) {
    await db.query('INSERT INTO management_department_scopes (user_id, department_id) VALUES ($1, $2)', [userId, departmentId]);
  }
}

export async function createUser(actor, input) {
  const temporaryPassword = input.password ?? generateTempPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const userId = await withTransaction(async (db) => {
    await validateScopes(input.role, input, db);
    try {
      const user = await usersRepository.createUser(
        { role: input.role, fullName: input.fullName, email: input.email, mobile: input.mobile, passwordHash, mustChangePassword: true },
        db,
      );
      if (input.role === ROLES.ADMIN) {
        await db.query('INSERT INTO admins (user_id, admin_code, designation) VALUES ($1, $2, $3)', [user.id, input.employeeCode, input.designation]);
      } else {
        await db.query('INSERT INTO management_staff (user_id, role, employee_code, designation) VALUES ($1, $2, $3, $4)', [
          user.id,
          input.role,
          input.employeeCode,
          input.designation,
        ]);
        await replaceScopes(db, user.id, input.role, input);
      }
      const created = await requireUser(user.id, db);
      await recordAdminAction(db, actor, {
        action: 'user.created',
        entityType: 'user',
        entityId: user.id,
        entityLabel: `${created.fullName} (${ROLE_LABELS[created.role]})`,
        next: { role: created.role, ...auditView(created) },
      });
      return user.id;
    } catch (err) {
      return rethrowUnique(err, UNIQUE);
    }
  });
  return { user: await requireUser(userId), temporaryPassword };
}

export async function updateUser(actor, userId, input) {
  await withTransaction(async (db) => {
    const before = await requireUser(userId, db);
    const hostelScopes = input.hostelScopes ?? before.hostelScopes.map((s) => ({ hostelId: s.hostelId, blockId: s.blockId }));
    const departmentIds = input.departmentIds ?? before.departments.map((d) => d.id);
    await validateScopes(before.role, { hostelScopes, departmentIds }, db);
    try {
      await db.query('UPDATE users SET full_name = COALESCE($2, full_name), email = COALESCE(lower($3), email), mobile = $4 WHERE id = $1', [
        userId,
        input.fullName ?? null,
        input.email ?? null,
        input.mobile === undefined ? before.mobile : input.mobile,
      ]);
      if (before.role === ROLES.ADMIN) {
        await db.query('UPDATE admins SET admin_code = COALESCE($2, admin_code), designation = $3 WHERE user_id = $1', [
          userId,
          input.employeeCode ?? null,
          input.designation === undefined ? before.designation : input.designation,
        ]);
      } else {
        await db.query('UPDATE management_staff SET employee_code = COALESCE($2, employee_code), designation = $3 WHERE user_id = $1', [
          userId,
          input.employeeCode ?? null,
          input.designation === undefined ? before.designation : input.designation,
        ]);
        await replaceScopes(db, userId, before.role, { hostelScopes, departmentIds });
      }
    } catch (err) {
      rethrowUnique(err, UNIQUE);
    }
    const after = await requireUser(userId, db);
    const changes = diff(auditView(before), auditView(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'user.updated',
        entityType: 'user',
        entityId: userId,
        entityLabel: `${after.fullName} (${ROLE_LABELS[after.role]})`,
        ...changes,
      });
    }
  });
  return requireUser(userId);
}

export async function setUserStatus(actor, userId, { isActive }) {
  if (userId === actor.id && !isActive) {
    throw ApiError.conflict("You can't deactivate your own account.", 'SELF_DEACTIVATION');
  }
  await withTransaction(async (db) => {
    const before = await requireUser(userId, db);
    if (before.isActive === isActive) return;
    if (!isActive && before.role === ROLES.ADMIN) {
      const { rows } = await db.query(
        `SELECT count(*) AS total FROM users u JOIN admins a ON a.user_id = u.id WHERE u.is_active AND u.deleted_at IS NULL AND u.id <> $1`,
        [userId],
      );
      if (!rows[0].total) throw ApiError.conflict('At least one active admin is required.', 'LAST_ADMIN');
    }
    await db.query('UPDATE users SET is_active = $2 WHERE id = $1', [userId, isActive]);
    if (!isActive) await revokeUserSessions(userId, { reason: 'account_deactivated' }, db);
    await recordAdminAction(db, actor, {
      action: isActive ? 'user.activated' : 'user.deactivated',
      entityType: 'user',
      entityId: userId,
      entityLabel: `${before.fullName} (${ROLE_LABELS[before.role]})`,
      previous: { isActive: before.isActive },
      next: { isActive },
    });
  });
  return requireUser(userId);
}

export async function resetUserPassword(actor, userId, { password }) {
  const temporaryPassword = password ?? generateTempPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await withTransaction(async (db) => {
    const user = await requireUser(userId, db);
    await usersRepository.updatePassword(userId, passwordHash, { mustChangePassword: true }, db);
    await revokeUserSessions(userId, { reason: 'password_reset_by_admin' }, db);
    await recordAdminAction(db, actor, {
      action: 'user.password_reset',
      entityType: 'user',
      entityId: userId,
      entityLabel: `${user.fullName} (${ROLE_LABELS[user.role]})`,
    });
  });
  return { temporaryPassword };
}

/** Active supervisors (optionally those covering a department) for forward / assign dialogs. */
export async function listSupervisors({ departmentId } = {}, db = pool) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, m.employee_code,
            COALESCE((SELECT json_agg(json_build_object('id', d.id, 'name', d.name) ORDER BY d.name)
                        FROM management_department_scopes ds JOIN departments d ON d.id = ds.department_id
                       WHERE ds.user_id = u.id), '[]') AS departments,
            (SELECT count(*) FROM complaints c WHERE c.supervisor_id = u.id AND c.deleted_at IS NULL
                AND c.status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled')) AS open_supervised
       FROM management_staff m JOIN users u ON u.id = m.user_id
      WHERE m.role = 'supervisor' AND u.is_active AND u.deleted_at IS NULL
        AND ($1::int IS NULL
             OR NOT EXISTS (SELECT 1 FROM management_department_scopes ds WHERE ds.user_id = u.id)
             OR EXISTS (SELECT 1 FROM management_department_scopes ds WHERE ds.user_id = u.id AND ds.department_id = $1))
      ORDER BY u.full_name`,
    [departmentId ?? null],
  );
  return rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    employeeCode: row.employee_code,
    departments: row.departments,
    openSupervised: row.open_supervised,
  }));
}
