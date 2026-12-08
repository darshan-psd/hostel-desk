import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';

/**
 * Departments (Electrical, Plumbing, Civil, Housekeeping, Food Services,
 * Laundry, IT…) and the regional (state) classifications used by Food
 * complaints. Both are admin-configurable; nothing that complaints refer to is
 * ever hard-deleted.
 */

const DEPT_UNIQUE = {
  departments_code_key: ['code', 'Another department uses this code'],
  departments_name_key: ['name', 'Another department has this name'],
};
const STATE_UNIQUE = { state_classifications_code_key: ['code', 'This code is already used'] };

const departmentDto = (row) => ({
  id: row.id,
  name: row.name,
  code: row.code,
  kind: row.kind,
  isMaintenance: row.is_maintenance,
  description: row.description,
  isActive: row.is_active,
  defaultSupervisor: row.default_supervisor_id ? { id: row.default_supervisor_id, fullName: row.default_supervisor_name, isActive: row.default_supervisor_active } : null,
  categories: row.categories ?? [],
  staffCount: row.staff_count ?? 0,
  openComplaints: row.open_complaints ?? 0,
});

const DEPT_SELECT = `
  SELECT d.*, su.full_name AS default_supervisor_name, su.is_active AS default_supervisor_active,
         COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.display_order)
                     FROM complaint_categories c WHERE c.department_id = d.id AND c.deleted_at IS NULL), '[]') AS categories,
         (SELECT count(*) FROM maintenance_staff ms JOIN users u ON u.id = ms.user_id
           WHERE ms.department_id = d.id AND u.is_active AND u.deleted_at IS NULL) AS staff_count,
         (SELECT count(*) FROM complaints x WHERE x.department_id = d.id AND x.deleted_at IS NULL
             AND x.status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled')) AS open_complaints
    FROM departments d LEFT JOIN users su ON su.id = d.default_supervisor_id`;

export async function listDepartments({ activeOnly = false } = {}) {
  const { rows } = await pool.query(
    `${DEPT_SELECT} WHERE d.deleted_at IS NULL ${activeOnly ? 'AND d.is_active' : ''} ORDER BY d.name`,
  );
  return rows.map(departmentDto);
}

async function requireDepartment(id, db = pool) {
  const { rows } = await db.query(`${DEPT_SELECT} WHERE d.id = $1 AND d.deleted_at IS NULL`, [id]);
  if (!rows[0]) throw ApiError.notFound('Department not found.', 'DEPARTMENT_NOT_FOUND');
  return rows[0];
}

async function assertSupervisor(userId, db) {
  if (!userId) return;
  const { rowCount } = await db.query(
    `SELECT 1 FROM management_staff m JOIN users u ON u.id = m.user_id
      WHERE m.user_id = $1 AND m.role = 'supervisor' AND u.is_active AND u.deleted_at IS NULL`,
    [userId],
  );
  if (!rowCount) throw ApiError.validation('Choose an active supervisor.', { defaultSupervisorId: 'Choose an active supervisor' });
}

const view = (row) => ({
  name: row.name,
  code: row.code,
  kind: row.kind,
  isMaintenance: row.is_maintenance,
  description: row.description,
  isActive: row.is_active,
  defaultSupervisorId: row.default_supervisor_id,
});

export async function createDepartment(actor, input) {
  const id = await withTransaction(async (db) => {
    await assertSupervisor(input.defaultSupervisorId, db);
    try {
      const { rows } = await db.query(
        `INSERT INTO departments (name, code, kind, is_maintenance, description, default_supervisor_id, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [input.name, input.code, input.kind, input.isMaintenance, input.description, input.defaultSupervisorId ?? null, input.isActive],
      );
      await recordAdminAction(db, actor, {
        action: 'department.created',
        entityType: 'department',
        entityId: rows[0].id,
        entityLabel: rows[0].name,
        next: view(rows[0]),
      });
      return rows[0].id;
    } catch (err) {
      return rethrowUnique(err, DEPT_UNIQUE);
    }
  });
  return departmentDto(await requireDepartment(id));
}

export async function updateDepartment(actor, id, input) {
  await withTransaction(async (db) => {
    const before = await requireDepartment(id, db);
    if (input.defaultSupervisorId) await assertSupervisor(input.defaultSupervisorId, db);
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE departments
            SET name = COALESCE($2, name), code = COALESCE($3, code), kind = COALESCE($4, kind),
                is_maintenance = COALESCE($5, is_maintenance), description = $6,
                default_supervisor_id = $7, is_active = COALESCE($8, is_active)
          WHERE id = $1 RETURNING *`,
        [
          id,
          input.name ?? null,
          input.code ?? null,
          input.kind ?? null,
          input.isMaintenance ?? null,
          input.description === undefined ? before.description : input.description,
          input.defaultSupervisorId === undefined ? before.default_supervisor_id : input.defaultSupervisorId,
          input.isActive ?? null,
        ],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, DEPT_UNIQUE);
    }
    const changes = diff(view(before), view(after));
    if (changes) {
      await recordAdminAction(db, actor, { action: 'department.updated', entityType: 'department', entityId: id, entityLabel: after.name, ...changes });
    }
  });
  return departmentDto(await requireDepartment(id));
}

export async function deleteDepartment(actor, id) {
  await withTransaction(async (db) => {
    const department = await requireDepartment(id, db);
    const { rows } = await db.query('SELECT count(*) AS total FROM complaints WHERE department_id = $1', [id]);
    if (rows[0].total > 0) {
      throw ApiError.conflict(
        `"${department.name}" has ${rows[0].total} complaint(s), so it can't be deleted. Deactivate it instead.`,
        'DEPARTMENT_IN_USE',
      );
    }
    // An account without departments covers all of them, so removing someone's only department would widen their access.
    const { rows: onlyHere } = await db.query(
      `SELECT u.full_name FROM management_department_scopes s JOIN users u ON u.id = s.user_id
        WHERE s.department_id = $1 AND u.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM management_department_scopes o WHERE o.user_id = s.user_id AND o.department_id <> $1)
        ORDER BY u.full_name`,
      [id],
    );
    if (onlyHere.length) {
      throw ApiError.conflict(
        `"${department.name}" is the only department of ${onlyHere.map((row) => row.full_name).join(', ')}. Give them another department under Management Users first.`,
        'DEPARTMENT_IN_USE',
      );
    }
    await db.query('UPDATE complaint_categories SET department_id = NULL WHERE department_id = $1', [id]);
    await db.query('UPDATE maintenance_staff SET department_id = NULL WHERE department_id = $1', [id]);
    await db.query('DELETE FROM management_department_scopes WHERE department_id = $1', [id]);
    await db.query('UPDATE departments SET deleted_at = now(), is_active = FALSE WHERE id = $1', [id]);
    await recordAdminAction(db, actor, { action: 'department.deleted', entityType: 'department', entityId: id, entityLabel: department.name, previous: view(department) });
  });
}

// ─── State / regional classifications ──────────────────────────────────────

const stateDto = (row) => ({
  id: row.id,
  code: row.code,
  name: row.name,
  description: row.description,
  displayOrder: row.display_order,
  isActive: row.is_active,
  complaintCount: row.complaint_count ?? 0,
});

export async function listStateClassifications({ activeOnly = false } = {}) {
  const { rows } = await pool.query(
    `SELECT s.*, (SELECT count(*) FROM complaints c WHERE c.state_classification_id = s.id) AS complaint_count
       FROM state_classifications s
      WHERE s.deleted_at IS NULL ${activeOnly ? 'AND s.is_active' : ''}
      ORDER BY s.display_order, s.name`,
  );
  return rows.map(stateDto);
}

export async function createStateClassification(actor, input) {
  return withTransaction(async (db) => {
    try {
      const { rows } = await db.query(
        `INSERT INTO state_classifications (code, name, description, is_active, display_order)
         VALUES ($1, $2, $3, $4, COALESCE((SELECT max(display_order) FROM state_classifications WHERE deleted_at IS NULL), 0) + 10)
         RETURNING *`,
        [input.code, input.name, input.description, input.isActive],
      );
      await recordAdminAction(db, actor, {
        action: 'state_classification.created',
        entityType: 'state_classification',
        entityId: rows[0].id,
        entityLabel: `${rows[0].name} (${rows[0].code})`,
        next: { code: rows[0].code, name: rows[0].name, isActive: rows[0].is_active },
      });
      return stateDto(rows[0]);
    } catch (err) {
      return rethrowUnique(err, STATE_UNIQUE);
    }
  });
}

export async function updateStateClassification(actor, id, input) {
  return withTransaction(async (db) => {
    const { rows: found } = await db.query('SELECT * FROM state_classifications WHERE id = $1 AND deleted_at IS NULL', [id]);
    const before = found[0];
    if (!before) throw ApiError.notFound('Classification not found.', 'NOT_FOUND');
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE state_classifications
            SET code = COALESCE($2, code), name = COALESCE($3, name), description = $4, is_active = COALESCE($5, is_active),
                display_order = COALESCE($6, display_order)
          WHERE id = $1 RETURNING *`,
        [id, input.code ?? null, input.name ?? null, input.description === undefined ? before.description : input.description, input.isActive ?? null, input.displayOrder ?? null],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, STATE_UNIQUE);
    }
    const pick = (row) => ({ code: row.code, name: row.name, description: row.description, isActive: row.is_active });
    const changes = diff(pick(before), pick(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'state_classification.updated',
        entityType: 'state_classification',
        entityId: id,
        entityLabel: `${after.name} (${after.code})`,
        ...changes,
      });
    }
    return stateDto(after);
  });
}
