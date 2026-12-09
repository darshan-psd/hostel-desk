import { pool, withTransaction } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { requireFaculty, transferPending } from './outpass.approvals.js';
import { auditConfig } from './outpass.audit.js';
import { LEVELS, levelForRole } from './outpass.constants.js';
import { currentPolicy } from './outpass.student.service.js';

/** Administrator configuration: schools, faculty assignments, outpass types and policy. */

// ─── Schools ────────────────────────────────────────────────────────────────

const SCHOOL_UNIQUE = { schools_name_key: ['name', 'A school with this name exists'], schools_code_key: ['code', 'This code is in use'] };
const schoolDto = (r) => ({ id: r.id, name: r.name, code: r.code, isActive: r.is_active, departments: r.departments ?? [] });

export async function listSchools() {
  const [{ rows: schools }, { rows: departments }] = await Promise.all([
    pool.query('SELECT * FROM schools WHERE deleted_at IS NULL ORDER BY name'),
    pool.query('SELECT id, name, code, school_id FROM academic_departments WHERE deleted_at IS NULL ORDER BY name'),
  ]);
  return {
    schools: schools.map((s) => schoolDto({ ...s, departments: departments.filter((d) => d.school_id === s.id).map(({ id, name, code }) => ({ id, name, code })) })),
    departments: departments.map((d) => ({ id: d.id, name: d.name, code: d.code, schoolId: d.school_id })),
  };
}

/**
 * Create or change a school. `departmentIds` is its full list of departments.
 * Moving a department can change its dean, so undecided applications follow.
 */
export async function saveSchool(actor, id, input) {
  return withTransaction(async (db) => {
    let before = null;
    let row;
    try {
      if (id) {
        before = (await db.query('SELECT * FROM schools WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
        if (!before) throw ApiError.notFound('School not found.', 'SCHOOL_NOT_FOUND');
        row = (await db.query('UPDATE schools SET name = $2, code = $3, is_active = $4 WHERE id = $1 RETURNING *', [id, input.name ?? before.name, input.code ?? before.code, input.isActive ?? before.is_active])).rows[0];
      } else row = (await db.query('INSERT INTO schools (name, code) VALUES ($1, $2) RETURNING *', [input.name, input.code])).rows[0];
    } catch (err) {
      rethrowUnique(err, SCHOOL_UNIQUE);
    }
    let moved = 0;
    if (input.departmentIds) {
      const { rowCount } = await db.query('SELECT 1 FROM academic_departments WHERE id = ANY($1::int[]) AND deleted_at IS NULL', [input.departmentIds]);
      if (rowCount !== new Set(input.departmentIds).size) throw ApiError.validation(undefined, { departmentIds: 'One of the departments no longer exists' });
      await db.query('UPDATE academic_departments SET school_id = NULL WHERE school_id = $1 AND id <> ALL($2::int[])', [row.id, input.departmentIds]);
      await db.query('UPDATE academic_departments SET school_id = $1 WHERE id = ANY($2::int[])', [row.id, input.departmentIds]);
      moved = await transferPending(db, actor, LEVELS[2]);
      moved += await transferPending(db, actor, LEVELS[3]);
    }
    await auditConfig(db, actor, id ? 'school.updated' : 'school.created', {
      entityType: 'school', entityId: row.id, entityLabel: row.name, previous: before && { name: before.name, code: before.code }, next: { name: row.name, code: row.code, departmentIds: input.departmentIds },
    });
    return { id: row.id, transferred: moved };
  });
}

export async function deleteSchool(actor, id) {
  await withTransaction(async (db) => {
    const { rows } = await db.query('SELECT * FROM schools WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
    if (!rows[0]) throw ApiError.notFound('School not found.', 'SCHOOL_NOT_FOUND');
    const { rowCount } = await db.query('SELECT 1 FROM academic_departments WHERE school_id = $1 AND deleted_at IS NULL UNION ALL SELECT 1 FROM dean_assignments WHERE school_id = $1 AND ended_at IS NULL UNION ALL SELECT 1 FROM ad_assignments WHERE school_id = $1 AND ended_at IS NULL', [id]);
    if (rowCount) throw ApiError.conflict('Move the departments and end the dean and AD assignments of this school first.', 'SCHOOL_IN_USE');
    await db.query('UPDATE schools SET deleted_at = now(), is_active = FALSE WHERE id = $1', [id]);
    await auditConfig(db, actor, 'school.deleted', { entityType: 'school', entityId: id, entityLabel: rows[0].name });
  });
}

// ─── Mentor / HOD / Dean assignments ────────────────────────────────────────

const TABLES = { mentor: 'mentor_assignments', hod: 'hod_assignments', ad: 'ad_assignments', dean: 'dean_assignments' };
const TARGET_LABEL = `CASE WHEN a.student_id IS NOT NULL THEN su.full_name || ' (' || s.register_number || ')'
  WHEN a.registry_id IS NOT NULL THEN sr.full_name || ' (' || sr.register_number || ')'
  ELSE ad.name || ', year ' || a.academic_year || COALESCE(', section ' || a.section, ', all sections') END`;
const LIST_SQL = {
  mentor: `SELECT a.*, a.mentor_id AS faculty_id, ${TARGET_LABEL} AS target, CASE WHEN a.department_id IS NULL THEN 'student' ELSE 'class' END AS kind
             FROM mentor_assignments a LEFT JOIN students s ON s.user_id = a.student_id LEFT JOIN users su ON su.id = a.student_id
             LEFT JOIN student_registry sr ON sr.id = a.registry_id LEFT JOIN academic_departments ad ON ad.id = a.department_id`,
  hod: `SELECT a.*, a.hod_id AS faculty_id, ad.name AS target, 'department' AS kind FROM hod_assignments a JOIN academic_departments ad ON ad.id = a.department_id`,
  ad: `SELECT a.*, a.ad_id AS faculty_id, COALESCE(sc.name, 'University-wide') AS target, CASE WHEN a.school_id IS NULL THEN 'university' ELSE 'school' END AS kind
         FROM ad_assignments a LEFT JOIN schools sc ON sc.id = a.school_id`,
  dean: `SELECT a.*, a.dean_id AS faculty_id, COALESCE(sc.name, 'University-wide') AS target, CASE WHEN a.school_id IS NULL THEN 'university' ELSE 'school' END AS kind
           FROM dean_assignments a LEFT JOIN schools sc ON sc.id = a.school_id`,
};

export async function listAssignments(role, query) {
  const page = pagination(query, 20);
  const params = [];
  const add = (value) => `$${params.push(value)}`;
  const where = [query.ended ? 'x.ended_at IS NOT NULL' : 'x.ended_at IS NULL'];
  if (query.facultyId) where.push(`x.faculty_id = ${add(query.facultyId)}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(x.target ILIKE ${p} OR u.full_name ILIKE ${p} OR m.employee_code ILIKE ${p})`);
  }
  const { rows } = await pool.query(
    `SELECT x.*, u.full_name, m.employee_code, u.is_active AND u.deleted_at IS NULL AS active, count(*) OVER () AS total_count
       FROM (${LIST_SQL[role]}) x JOIN users u ON u.id = x.faculty_id JOIN management_staff m ON m.user_id = u.id
      WHERE ${where.join(' AND ')} ORDER BY x.target, x.id LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return {
    items: rows.map((r) => ({
      id: r.id, kind: r.kind, target: r.target, faculty: { id: r.faculty_id, name: r.full_name, employeeCode: r.employee_code, isActive: r.active },
      departmentId: r.department_id ?? null, academicYear: r.academic_year ?? null, section: r.section ?? null, schoolId: r.school_id ?? null, createdAt: r.created_at, endedAt: r.ended_at,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}

/** The target columns for a new assignment, checked to exist. */
async function targetOf(db, role, input) {
  const exists = async (sql, value, field, message) => {
    if (!(await db.query(sql, [value])).rowCount) throw ApiError.validation(undefined, { [field]: message });
  };
  const department = () => exists('SELECT 1 FROM academic_departments WHERE id = $1 AND deleted_at IS NULL', input.departmentId ?? null, 'departmentId', 'Choose a department');
  if (role === ROLES.HOD) {
    await department();
    return { department_id: input.departmentId };
  }
  if (role === ROLES.DEAN || role === ROLES.AD) {
    if (input.schoolId) await exists('SELECT 1 FROM schools WHERE id = $1 AND deleted_at IS NULL', input.schoolId, 'schoolId', 'Choose a school');
    return { school_id: input.schoolId ?? null };
  }
  if (input.registerNumber) {
    // Prefer the roster entry: it exists before the student registers and stays afterwards.
    const { rows: roster } = await db.query('SELECT id FROM student_registry WHERE register_number = $1', [input.registerNumber]);
    if (roster[0]) return { registry_id: roster[0].id };
    const { rows } = await db.query('SELECT user_id FROM students WHERE register_number = $1', [input.registerNumber]);
    if (!rows[0]) throw ApiError.validation(undefined, { registerNumber: 'No student has this roll number' });
    return { student_id: rows[0].user_id };
  }
  await department();
  if (!input.academicYear) throw ApiError.validation(undefined, { academicYear: 'Choose a year' });
  return { department_id: input.departmentId, academic_year: input.academicYear, section: input.section ?? null };
}

const label = async (db, role, id) => (await db.query(`SELECT x.target, u.full_name FROM (${LIST_SQL[role]}) x JOIN users u ON u.id = x.faculty_id WHERE x.id = $1`, [id])).rows[0];

/**
 * Put `facultyId` in charge of a target. The current holder's assignment is
 * ended, not overwritten. Also used by the student import.
 */
export async function assignTarget(db, actor, role, facultyId, target, { transfer = true } = {}) {
  const level = levelForRole(role);
  const table = TABLES[role];
  const faculty = await requireFaculty(db, facultyId, role, level.label);
  const keys = role === ROLES.MENTOR ? ['registry_id', 'student_id', 'department_id', 'academic_year', 'section'] : Object.keys(target);
  // One assignment change at a time per level, so the "current holder" can't change underneath.
  await db.query('SELECT pg_advisory_xact_lock(74201008, $1)', [level.level]);
  const { rows: current } = await db.query(
    `SELECT id, ${level.column} AS faculty_id FROM ${table} WHERE ended_at IS NULL AND ${keys.map((key, i) => `${key} IS NOT DISTINCT FROM $${i + 1}`).join(' AND ')}`,
    keys.map((key) => target[key] ?? null),
  );
  if (current[0]?.faculty_id === faculty.id) return { id: current[0].id, unchanged: true, transferred: 0 };
  const previous = current[0] ? await label(db, role, current[0].id) : null;
  if (current[0]) await db.query(`UPDATE ${table} SET ended_at = now(), ended_by = $2 WHERE id = $1`, [current[0].id, actor.id]);
  const columns = Object.keys(target);
  const { rows } = await db.query(
    `INSERT INTO ${table} (${level.column}, assigned_by${columns.map((c) => `, ${c}`).join('')}) VALUES ($1, $2${columns.map((_, i) => `, $${i + 3}`).join('')}) RETURNING id`,
    [faculty.id, actor.id, ...Object.values(target)],
  );
  const next = await label(db, role, rows[0].id);
  // A new assignment can also take over from a broader one (e.g. section over year).
  const transferred = transfer ? await transferPending(db, actor, level) : 0;
  await auditConfig(db, actor, `${role}_assignment.${current[0] ? 'changed' : 'created'}`, {
    entityType: `${role}_assignment`, entityId: rows[0].id, entityLabel: next.target, previous: previous && { [role]: previous.full_name }, next: { [role]: next.full_name, transferred },
  });
  return { id: rows[0].id, transferred };
}

export const createAssignment = (actor, role, { facultyId, transferPending: transfer, ...input }) =>
  withTransaction(async (db) => assignTarget(db, actor, role, facultyId, await targetOf(db, role, input), { transfer }));

async function activeAssignment(db, role, id) {
  const { rows } = await db.query(`SELECT * FROM ${TABLES[role]} WHERE id = $1 AND ended_at IS NULL FOR UPDATE`, [id]);
  if (!rows[0]) throw ApiError.notFound('Assignment not found.', 'ASSIGNMENT_NOT_FOUND');
  return rows[0];
}

/** Hand an existing assignment to someone else. */
export const changeAssignment = (actor, role, id, { facultyId, transferPending: transfer }) =>
  withTransaction(async (db) => {
    const row = await activeAssignment(db, role, id);
    const keys = { mentor: ['registry_id', 'student_id', 'department_id', 'academic_year', 'section'], hod: ['department_id'], ad: ['school_id'], dean: ['school_id'] }[role];
    return assignTarget(db, actor, role, facultyId, Object.fromEntries(keys.map((key) => [key, row[key]])), { transfer });
  });

export const endAssignment = (actor, role, id) =>
  withTransaction(async (db) => {
    const row = await activeAssignment(db, role, id);
    const level = levelForRole(role);
    const before = await label(db, role, id);
    await db.query(`UPDATE ${TABLES[role]} SET ended_at = now(), ended_by = $2 WHERE id = $1`, [id, actor.id]);
    const transferred = await transferPending(db, actor, level, row[level.column]);
    await auditConfig(db, actor, `${role}_assignment.ended`, { entityType: `${role}_assignment`, entityId: id, entityLabel: before.target, previous: { [role]: before.full_name }, next: { transferred } });
    return { transferred };
  });

/** Active faculty accounts for the pickers. */
export async function facultyOptions() {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name AS name, m.role::text AS role, m.employee_code AS code FROM management_staff m JOIN users u ON u.id = m.user_id
      WHERE m.role::text = ANY($1::text[]) AND u.is_active AND u.deleted_at IS NULL ORDER BY u.full_name`,
    [LEVELS.map((l) => l.role)],
  );
  return rows;
}

// ─── Types and policy ───────────────────────────────────────────────────────

const typeDto = (t) => ({
  id: t.id, code: t.code, name: t.name, description: t.description, requiresAttachment: t.requires_attachment, requiresEmergencyContact: t.requires_emergency_contact,
  maxDurationHours: t.max_duration_hours, minNoticeHours: t.min_notice_hours, displayOrder: t.display_order, isActive: t.is_active,
});
export const listTypes = async () => (await pool.query('SELECT * FROM outpass_types ORDER BY display_order, name')).rows.map(typeDto);

export async function saveType(actor, id, input) {
  return withTransaction(async (db) => {
    const before = id ? (await db.query('SELECT * FROM outpass_types WHERE id = $1 FOR UPDATE', [id])).rows[0] : null;
    if (id && !before) throw ApiError.notFound('Outpass type not found.', 'TYPE_NOT_FOUND');
    const next = { requiresAttachment: false, requiresEmergencyContact: false, displayOrder: 100, isActive: true, ...(before && typeDto(before)), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
    const values = [next.name, next.description ?? null, next.requiresAttachment, next.requiresEmergencyContact, next.maxDurationHours ?? null, next.minNoticeHours ?? null, next.displayOrder, next.isActive];
    try {
      const { rows } = id
        ? await db.query('UPDATE outpass_types SET name = $1, description = $2, requires_attachment = $3, requires_emergency_contact = $4, max_duration_hours = $5, min_notice_hours = $6, display_order = $7, is_active = $8 WHERE id = $9 RETURNING *', [...values, id])
        : await db.query('INSERT INTO outpass_types (name, description, requires_attachment, requires_emergency_contact, max_duration_hours, min_notice_hours, display_order, is_active, code) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *', [...values, next.code]);
      await auditConfig(db, actor, id ? 'outpass_type.updated' : 'outpass_type.created', { entityType: 'outpass_type', entityId: rows[0].id, entityLabel: rows[0].name, previous: before && typeDto(before), next: typeDto(rows[0]) });
      return typeDto(rows[0]);
    } catch (err) {
      return rethrowUnique(err, { outpass_types_code_key: ['code', 'This code is in use'], outpass_types_name_key: ['name', 'A type with this name exists'] });
    }
  });
}

const policyDto = (p) => ({
  maxDurationHours: p.max_duration_hours, minNoticeHours: p.min_notice_hours, maxAdvanceDays: p.max_advance_days, maxPendingRequests: p.max_pending_requests,
  maxAttachments: p.max_attachments, notifyWardenOnGeneration: p.notify_warden_on_generation, declaration: p.declaration, emergencyApproverRoles: p.emergency_approver_roles,
});
export const getPolicy = async () => {
  const policy = await currentPolicy();
  return { ...policyDto(policy), version: policy.id, updatedAt: policy.created_at };
};

/** A change adds a version; submitted applications keep the version they were made under. */
export async function savePolicy(actor, input) {
  await withTransaction(async (db) => {
    const { rows: [before] } = await db.query('SELECT * FROM outpass_policies WHERE is_current FOR UPDATE');
    const next = { ...policyDto(before), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
    await db.query('UPDATE outpass_policies SET is_current = FALSE WHERE id = $1', [before.id]);
    const { rows: [row] } = await db.query(
      `INSERT INTO outpass_policies (max_duration_hours, min_notice_hours, max_advance_days, max_pending_requests, max_attachments, notify_warden_on_generation, declaration, created_by, emergency_approver_roles)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [next.maxDurationHours, next.minNoticeHours, next.maxAdvanceDays, next.maxPendingRequests, next.maxAttachments, next.notifyWardenOnGeneration, next.declaration, actor.id, next.emergencyApproverRoles],
    );
    await auditConfig(db, actor, 'outpass_policy.updated', { entityType: 'outpass_policy', entityId: row.id, entityLabel: 'Outpass policy', previous: policyDto(before), next });
  });
  return getPolicy();
}
