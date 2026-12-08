import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { localSql } from '../../utils/time.js';
import { studentScopeSql } from '../access/scope.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { NORMALISERS, textCell } from '../student-import/import.normalize.js';
import { deptKey, resolveDepartment, ROSTER_UNREGISTERED } from '../student-import/import.validate.js';

/**
 * Student directory and records. A "student" is either
 *   - an account (users + students), created by QR registration, or
 *   - a roster entry (student_registry) added manually or by import that has
 *     not registered yet ("awaiting registration").
 * Manual entry and import never create accounts or passwords: students
 * activate through the existing QR + email-code registration.
 */

const ROOM_JOINS = (roomExpr) => `
  LEFT JOIN rooms r ON r.id = ${roomExpr}
  LEFT JOIN floors f ON f.id = r.floor_id
  LEFT JOIN blocks b ON b.id = r.block_id
  LEFT JOIN hostels h ON h.id = b.hostel_id`;

const ROOM_COLUMNS = `r.id AS room_id, r.room_number, f.id AS floor_id, f.floor_number, b.id AS block_id, b.name AS block_name,
  h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code`;

/** One row per student: accounts first-class, plus roster entries without an account. */
export const DIRECTORY_CTE = `
  dir AS (
    SELECT 'account'::text AS kind, u.id, COALESCE(s.registry_id, sr.id) AS registry_id, u.full_name, s.register_number, u.email, u.mobile,
           s.alternate_mobile, s.department, s.academic_year, s.course, s.batch, s.section, s.admission_date, s.expected_graduation_date,
           s.academic_status, s.account_status, u.last_login_at, u.created_at, s.bed_number, s.verified_at,
           CASE WHEN sr.source IN ('manual', 'excel') THEN sr.source ELSE 'qr' END AS source, TRUE AS registered,
           ${ROOM_COLUMNS},
           (SELECT count(*) FROM complaints c WHERE c.student_id = u.id AND c.deleted_at IS NULL) AS complaint_count
      FROM students s
      JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
      LEFT JOIN student_registry sr ON sr.id = s.registry_id OR (s.registry_id IS NULL AND sr.register_number = s.register_number)
      LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
      ${ROOM_JOINS('ra.room_id')}
    UNION ALL
    SELECT 'roster', sr.id, sr.id, sr.full_name, sr.register_number, sr.email, sr.mobile, sr.alternate_mobile, sr.department,
           sr.academic_year, sr.course, sr.batch, sr.section, sr.admission_date, sr.expected_graduation_date, NULL,
           CASE WHEN sr.is_active THEN 'awaiting_registration' ELSE 'inactive' END, NULL, sr.created_at, sr.bed_number, NULL,
           sr.source, FALSE, ${ROOM_COLUMNS}, 0
      FROM student_registry sr
      ${ROOM_JOINS('sr.allocated_room_id')}
     WHERE ${ROSTER_UNREGISTERED}
  )`;

const SORTS = {
  name: 'full_name', register: 'register_number', department: 'department', year: 'academic_year', hostel: 'hostel_code',
  room: 'room_number', created: 'created_at', lastLogin: 'last_login_at', complaints: 'complaint_count', graduation: 'expected_graduation_date',
};

export function toDirectoryDto(row) {
  return {
    key: `${row.kind}-${row.id}`,
    kind: row.kind,
    id: row.id,
    registryId: row.registry_id,
    registered: row.registered,
    fullName: row.full_name,
    registerNumber: row.register_number,
    email: row.email,
    mobile: row.mobile,
    alternateMobile: row.alternate_mobile,
    department: row.department,
    academicYear: row.academic_year,
    course: row.course,
    batch: row.batch,
    section: row.section,
    admissionDate: row.admission_date,
    expectedGraduationDate: row.expected_graduation_date,
    academicStatus: row.academic_status,
    accountStatus: row.account_status,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    source: row.source,
    bedNumber: row.bed_number,
    complaintCount: row.complaint_count,
    room: row.room_id
      ? {
          id: row.room_id,
          roomNumber: row.room_number,
          floor: { id: row.floor_id, number: row.floor_number },
          block: { id: row.block_id, name: row.block_name },
          hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
        }
      : null,
  };
}

/** WHERE clauses for directory filters (shared by list, summary and export). */
export function directoryWhere(query, scope, add) {
  const where = [];
  const registration = query.registration ?? 'registered';
  if (registration === 'registered') where.push("dir.kind = 'account'");
  if (registration === 'pending') where.push("dir.kind = 'roster'");
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(dir.full_name ILIKE ${p} OR dir.register_number ILIKE ${p} OR dir.email ILIKE ${p} OR dir.mobile ILIKE ${p} OR dir.room_number ILIKE ${p})`);
  }
  const eq = (col, value) => value !== undefined && value !== null && value !== '' && where.push(`dir.${col} = ${add(value)}`);
  eq('hostel_id', query.hostelId);
  eq('block_id', query.blockId);
  eq('floor_id', query.floorId);
  eq('room_id', query.roomId);
  eq('department', query.department);
  eq('academic_year', query.academicYear);
  eq('batch', query.batch);
  eq('account_status', query.accountStatus);
  eq('academic_status', query.academicStatus);
  eq('source', query.source);
  if (query.admissionYear) where.push(`extract(year from dir.admission_date) = ${add(query.admissionYear)}`);
  if (query.roomStatus === 'assigned') where.push('dir.room_id IS NOT NULL');
  if (query.roomStatus === 'unassigned') {
    where.push('dir.room_id IS NULL');
    // Same rule as the "Without room" count: students who left don't need a room. An explicit status filter wins.
    if (!query.accountStatus) where.push("dir.account_status IN ('active', 'awaiting_registration')");
  }
  if (query.lifecycle === 'graduating') where.push(`dir.account_status = 'active' AND dir.expected_graduation_date <= ${localSql('now()')}::date + 60`);
  const scopeSql = studentScopeSql(scope, add, { hostel: 'dir.hostel_id', block: 'dir.block_id' });
  if (scopeSql) where.push(scopeSql);
  return where;
}

export async function listDirectory(query, scope = { all: true }, { all = false } = {}) {
  const page = pagination(query, 20);
  const params = [];
  const add = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where = directoryWhere(query, scope, add);
  const sort = SORTS[query.sort] ?? 'full_name';
  const order = query.order === 'desc' ? 'DESC' : 'ASC';
  const limit = all ? `LIMIT ${add(10_000)}` : `LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`;
  const { rows } = await pool.query(
    `WITH ${DIRECTORY_CTE}
     SELECT count(*) OVER () AS total_count, dir.* FROM dir
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY dir.${sort} ${order} NULLS LAST, dir.full_name, dir.kind, dir.id ${limit}`,
    params,
  );
  return { items: rows.map(toDirectoryDto), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

/** Summary cards: totals within the caller's scope (filters are not applied). */
export async function directorySummary(scope = { all: true }) {
  const params = [];
  const scopeSql = studentScopeSql(scope, (v) => {
    params.push(v);
    return `$${params.length}`;
  }, { hostel: 'dir.hostel_id', block: 'dir.block_id' });
  const { rows } = await pool.query(
    `WITH ${DIRECTORY_CTE}
     SELECT count(*) AS total,
            count(*) FILTER (WHERE kind = 'account') AS registered,
            count(*) FILTER (WHERE kind = 'account' AND account_status = 'active') AS active,
            count(*) FILTER (WHERE account_status IN ('inactive', 'suspended', 'deactivated')) AS inactive,
            count(*) FILTER (WHERE account_status = 'awaiting_registration') AS awaiting,
            count(*) FILTER (WHERE room_id IS NOT NULL) AS with_room,
            count(*) FILTER (WHERE room_id IS NULL AND account_status IN ('active', 'awaiting_registration')) AS without_room,
            count(*) FILTER (WHERE source = 'excel') AS excel,
            count(*) FILTER (WHERE source = 'qr') AS qr,
            count(*) FILTER (WHERE source = 'manual') AS manual
       FROM dir ${scopeSql ? `WHERE ${scopeSql}` : ''}`,
    params,
  );
  return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, Number(v)]));
}

// ─── Validation shared by manual entry and edits (same rules as the import) ──

const FIELD_RULES = {
  fullName: ['name', 'Full name'],
  registerNumber: ['identifier', 'Register number'],
  email: ['email', 'Email'],
  mobile: ['phone', 'Phone number'],
  alternateMobile: ['phone', 'Alternate phone'],
  course: ['text', 'Course', 80],
  batch: ['text', 'Batch', 40],
  section: ['section', 'Section'],
  bedNumber: ['text', 'Bed number', 10],
  admissionDate: ['date', 'Admission date'],
  expectedGraduationDate: ['graduation', 'Expected graduation'],
  academicYear: ['academicYear', 'Academic year'],
};
const REQUIRED = ['fullName', 'registerNumber', 'email', 'mobile', 'department', 'academicYear'];

async function normaliseInput(input, { partial = false } = {}) {
  const out = {};
  const errors = {};
  for (const [key, [type, , max]] of Object.entries(FIELD_RULES)) {
    if (input[key] === undefined) continue;
    if (input[key] === null || input[key] === '') {
      out[key] = null;
      continue;
    }
    const res = NORMALISERS[type](textCell(String(input[key])), { max });
    const error = res.issues.find((i) => i.severity === 'error');
    if (error) errors[key] = error.message;
    else out[key] = res.value;
  }
  if (input.department !== undefined) {
    if (!input.department) out.department = null;
    else {
      const { rows } = await pool.query('SELECT id, name, code, aliases, is_active FROM academic_departments WHERE deleted_at IS NULL');
      const d = resolveDepartment(input.department, rows);
      if (d.error) errors.department = d.error.message;
      else out.department = d.department.name;
    }
  }
  for (const key of REQUIRED) {
    if ((!partial || input[key] !== undefined) && (out[key] === null || out[key] === undefined) && !errors[key]) {
      errors[key] = 'This field is required.';
    }
  }
  if (Object.keys(errors).length) throw ApiError.validation('Please correct the highlighted fields.', errors);
  return out;
}

/** Lock a room and check it can take one more student (occupants + reservations, excluding `exceptRegistryId`). */
export async function lockRoomWithBed(db, roomId, { exceptRegistryId = null } = {}) {
  const { rows } = await db.query(
    `SELECT r.id, r.capacity, r.is_active AND f.is_active AND b.is_active AND h.is_active AS active, r.room_number, b.name AS block_name, h.code AS hostel_code
       FROM rooms r JOIN floors f ON f.id = r.floor_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE r.id = $1 AND r.deleted_at IS NULL FOR UPDATE OF r`,
    [roomId],
  );
  const room = rows[0];
  if (!room) throw ApiError.validation('Choose a valid room.', { roomId: 'Room not found' });
  if (!room.active) throw ApiError.validation('That room is inactive.', { roomId: 'Room is inactive' });
  const { rows: used } = await db.query(
    `SELECT (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = $1 AND ra.vacated_at IS NULL)
          + (SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = $1 AND sr.is_active AND sr.id IS DISTINCT FROM $2 AND ${ROSTER_UNREGISTERED}) AS used`,
    [roomId, exceptRegistryId],
  );
  if (Number(used[0].used) >= room.capacity) {
    throw ApiError.conflict(`${room.hostel_code} · ${room.block_name} · Room ${room.room_number} is full.`, 'ROOM_FULL');
  }
  return room;
}

async function assertIdentityFree(db, { registerNumber, email }, { registryId = null, userId = null } = {}) {
  const errors = {};
  if (registerNumber) {
    const { rows } = await db.query(
      `SELECT 1 FROM student_registry WHERE register_number = $1 AND id IS DISTINCT FROM $2
       UNION ALL SELECT 1 FROM students WHERE register_number = $1 AND user_id IS DISTINCT FROM $3`,
      [registerNumber, registryId, userId],
    );
    if (rows.length) errors.registerNumber = 'A student with this register number already exists.';
  }
  if (email) {
    const { rows } = await db.query(
      `SELECT 1 FROM student_registry WHERE email = $1 AND id IS DISTINCT FROM $2
       UNION ALL SELECT 1 FROM users WHERE email = $1 AND deleted_at IS NULL AND id IS DISTINCT FROM $3`,
      [email, registryId, userId],
    );
    if (rows.length) errors.email = 'This email already belongs to another student or user.';
  }
  if (Object.keys(errors).length) throw new ApiError(409, Object.values(errors)[0], { code: 'DUPLICATE_STUDENT', details: { fields: errors } });
}

// ─── Roster entries (manual / imported, not yet registered) ────────────────

export async function getRosterStudent(registryId, scope = { all: true }) {
  const params = [registryId];
  const scopeSql = studentScopeSql(scope, (v) => {
    params.push(v);
    return `$${params.length}`;
  }, { hostel: 'dir.hostel_id', block: 'dir.block_id' });
  const { rows } = await pool.query(
    `WITH ${DIRECTORY_CTE}
     SELECT dir.*, sr.is_active, sr.deactivated_at, sr.deactivation_reason, sr.import_session_id, cu.full_name AS created_by_name,
            uu.full_name AS updated_by_name, sr.updated_at
       FROM dir JOIN student_registry sr ON sr.id = dir.registry_id
       LEFT JOIN users cu ON cu.id = sr.created_by LEFT JOIN users uu ON uu.id = sr.updated_by
      WHERE dir.kind = 'roster' AND dir.id = $1 ${scopeSql ? `AND ${scopeSql}` : ''}`,
    params,
  );
  if (!rows[0]) {
    const account = await pool.query('SELECT s.user_id FROM students s JOIN student_registry sr ON sr.id = $1 WHERE s.registry_id = sr.id OR s.register_number = sr.register_number', [registryId]);
    if (account.rows[0]) return { registeredAs: account.rows[0].user_id };
    throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
  }
  const r = rows[0];
  return {
    ...toDirectoryDto(r),
    isActive: r.is_active,
    deactivatedAt: r.deactivated_at,
    deactivationReason: r.deactivation_reason,
    importSessionId: r.import_session_id,
    createdBy: r.created_by_name,
    updatedBy: r.updated_by_name,
    updatedAt: r.updated_at,
  };
}

/** Add one student manually (roster entry; the student registers by QR to get an account). */
export async function createStudent(actor, input) {
  const v = await normaliseInput(input);
  const id = await withTransaction(async (db) => {
    await assertIdentityFree(db, v);
    if (input.roomId) await lockRoomWithBed(db, input.roomId);
    let rows;
    try {
      ({ rows } = await db.query(
        `INSERT INTO student_registry (register_number, full_name, department, academic_year, email, mobile, alternate_mobile, course, batch,
                                       admission_date, expected_graduation_date, allocated_room_id, bed_number, is_active, source, created_by, updated_by, section)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'manual',$15,$15,$16) RETURNING id`,
        [v.registerNumber, v.fullName, v.department, v.academicYear, v.email, v.mobile, v.alternateMobile ?? null, v.course ?? null, v.batch ?? null,
          v.admissionDate ?? null, v.expectedGraduationDate ?? null, input.roomId ?? null, v.bedNumber ?? null, input.accountStatus !== 'inactive', actor.id, v.section ?? null],
      ));
    } catch (err) {
      if (err.code === '23505') throw ApiError.conflict('A student with this register number or email already exists.', 'DUPLICATE_STUDENT');
      throw err;
    }
    await recordAdminAction(db, actor, {
      action: 'student.created', entityType: 'student_registry', entityId: rows[0].id, entityLabel: `${v.fullName} (${v.registerNumber})`,
      next: { source: 'manual', department: v.department, academicYear: v.academicYear, roomId: input.roomId ?? null },
    });
    return rows[0].id;
  });
  return getRosterStudent(id);
}

const ROSTER_COLUMNS = {
  fullName: 'full_name', registerNumber: 'register_number', email: 'email', mobile: 'mobile', alternateMobile: 'alternate_mobile',
  department: 'department', academicYear: 'academic_year', course: 'course', batch: 'batch', section: 'section', admissionDate: 'admission_date',
  expectedGraduationDate: 'expected_graduation_date', bedNumber: 'bed_number',
};

export async function updateRosterStudent(actor, registryId, input) {
  const v = await normaliseInput(input, { partial: true });
  await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT sr.* FROM student_registry sr WHERE sr.id = $1 AND ${ROSTER_UNREGISTERED} FOR UPDATE`, [registryId]);
    const before = rows[0];
    if (!before) throw ApiError.notFound('Student not found or already registered.', 'STUDENT_NOT_FOUND');
    await assertIdentityFree(db, { registerNumber: v.registerNumber !== before.register_number ? v.registerNumber : null, email: v.email !== before.email ? v.email : null }, { registryId });
    const sets = Object.entries(v).filter(([k]) => ROSTER_COLUMNS[k]).map(([k, val]) => [ROSTER_COLUMNS[k], val]);
    if (input.roomId !== undefined && input.roomId !== before.allocated_room_id) {
      if (input.roomId) await lockRoomWithBed(db, input.roomId, { exceptRegistryId: registryId });
      sets.push(['allocated_room_id', input.roomId]);
    }
    if (!sets.length) return;
    await db.query(
      `UPDATE student_registry SET ${sets.map(([c], i) => `${c} = $${i + 3}`).join(', ')}, updated_by = $2 WHERE id = $1`,
      [registryId, actor.id, ...sets.map(([, val]) => val)],
    );
    await recordAdminAction(db, actor, {
      action: 'student.updated', entityType: 'student_registry', entityId: registryId, entityLabel: `${before.full_name} (${before.register_number})`,
      previous: Object.fromEntries(sets.map(([c]) => [c, before[c] ?? null])), next: Object.fromEntries(sets),
    });
  });
  return getRosterStudent(registryId);
}

export async function setRosterStatus(actor, registryId, { active, reason }) {
  await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT sr.* FROM student_registry sr WHERE sr.id = $1 AND ${ROSTER_UNREGISTERED} FOR UPDATE`, [registryId]);
    const before = rows[0];
    if (!before) throw ApiError.notFound('Student not found or already registered.', 'STUDENT_NOT_FOUND');
    if (before.is_active === active) return;
    if (active && before.allocated_room_id) await lockRoomWithBed(db, before.allocated_room_id, { exceptRegistryId: registryId });
    await db.query(
      `UPDATE student_registry SET is_active = $2, deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
              deactivation_reason = CASE WHEN $2 THEN NULL ELSE $3 END, updated_by = $4 WHERE id = $1`,
      [registryId, active, reason ?? null, actor.id],
    );
    await recordAdminAction(db, actor, {
      action: active ? 'student.roster_activated' : 'student.roster_deactivated', entityType: 'student_registry', entityId: registryId,
      entityLabel: `${before.full_name} (${before.register_number})`, next: { reason: reason ?? null },
    });
  });
  return getRosterStudent(registryId);
}

const ACCOUNT_COLUMNS = {
  fullName: ['users', 'full_name'], email: ['users', 'email'], mobile: ['users', 'mobile'],
  alternateMobile: ['students', 'alternate_mobile'], department: ['students', 'department'], academicYear: ['students', 'academic_year'],
  course: ['students', 'course'], batch: ['students', 'batch'], section: ['students', 'section'], admissionDate: ['students', 'admission_date'],
  expectedGraduationDate: ['students', 'expected_graduation_date'], bedNumber: ['students', 'bed_number'],
};

/** Edit a registered student's profile. The register number of an account never changes here. */
export async function updateAccountStudent(actor, userId, input) {
  if (input.registerNumber !== undefined) throw ApiError.validation('The register number of a registered student cannot be changed.', { registerNumber: 'Cannot be changed after registration' });
  const v = await normaliseInput(input, { partial: true });
  await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT u.full_name, u.email, u.mobile, s.* FROM students s JOIN users u ON u.id = s.user_id
        WHERE s.user_id = $1 AND u.deleted_at IS NULL FOR UPDATE OF s, u`,
      [userId],
    );
    const before = rows[0];
    if (!before) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
    if (v.email && v.email !== before.email) {
      if (!input.confirmEmailChange) throw ApiError.validation('Confirm the email change: the student signs in with this address.', { email: 'Tick "confirm email change" to change the sign-in email' });
      await assertIdentityFree(db, { email: v.email }, { userId, registryId: before.registry_id });
    }
    const users = [];
    const students = [];
    for (const [k, val] of Object.entries(v)) {
      const target = ACCOUNT_COLUMNS[k];
      if (!target) continue;
      const current = before[target[1]];
      const cur = current instanceof Date ? current.toISOString().slice(0, 10) : current;
      if (String(cur ?? '') === String(val ?? '')) continue;
      (target[0] === 'users' ? users : students).push([target[1], val]);
    }
    if (!users.length && !students.length) return;
    if (users.some(([c, val]) => ['full_name', 'email', 'mobile'].includes(c) && val === null)) {
      throw ApiError.validation('Name, email and phone cannot be empty.', {});
    }
    const update = (table, key, sets) => sets.length && db.query(
      `UPDATE ${table} SET ${sets.map(([c], i) => `${c} = $${i + 2}`).join(', ')} WHERE ${key} = $1`,
      [userId, ...sets.map(([, val]) => val)],
    );
    await update('users', 'id', users);
    await update('students', 'user_id', students);
    // Keep the linked roster entry in step, so records and identity checks agree.
    if (before.registry_id) {
      const roster = [...users, ...students].map(([c, val]) => [c, val]).filter(([c]) => Object.values(ROSTER_COLUMNS).includes(c));
      if (roster.length) {
        await db.query(
          `UPDATE student_registry SET ${roster.map(([c], i) => `${c} = $${i + 3}`).join(', ')}, updated_by = $2 WHERE id = $1`,
          [before.registry_id, actor.id, ...roster.map(([, val]) => val)],
        );
      }
    }
    await recordAdminAction(db, actor, {
      action: 'student.updated', entityType: 'student', entityId: userId, entityLabel: `${before.full_name} (${before.register_number})`,
      previous: Object.fromEntries([...users, ...students].map(([c]) => [c, before[c] ?? null])),
      next: Object.fromEntries([...users, ...students]),
    });
  });
}

// ─── Form options ───────────────────────────────────────────────────────────

export async function formOptions() {
  const [departments, hostels, blocks, floors] = await Promise.all([
    pool.query('SELECT id, name, code, aliases, is_active FROM academic_departments WHERE deleted_at IS NULL ORDER BY name'),
    pool.query('SELECT id, name, code FROM hostels WHERE deleted_at IS NULL AND is_active ORDER BY code'),
    pool.query('SELECT id, hostel_id, name, code FROM blocks WHERE deleted_at IS NULL AND is_active ORDER BY name'),
    pool.query('SELECT id, block_id, floor_number, label FROM floors WHERE deleted_at IS NULL AND is_active ORDER BY floor_number'),
  ]);
  return {
    departments: departments.rows.map((d) => ({ id: d.id, name: d.name, code: d.code, aliases: d.aliases, isActive: d.is_active })),
    hostels: hostels.rows.map((h) => ({
      ...h,
      blocks: blocks.rows.filter((b) => b.hostel_id === h.id).map((b) => ({
        id: b.id, name: b.name, code: b.code,
        floors: floors.rows.filter((f) => f.block_id === b.id).map((f) => ({ id: f.id, number: f.floor_number, label: f.label })),
      })),
    })),
  };
}

/** Rooms of a block (optionally one floor) with free beds = capacity − occupants − reservations. */
export async function roomOptions({ blockId, floorId }) {
  const { rows } = await pool.query(
    `SELECT r.id, r.room_number, f.floor_number, r.capacity,
            (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied,
            (SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = r.id AND sr.is_active AND ${ROSTER_UNREGISTERED}) AS reserved
       FROM rooms r JOIN floors f ON f.id = r.floor_id
      WHERE r.block_id = $1 AND ($2::int IS NULL OR r.floor_id = $2) AND r.deleted_at IS NULL AND r.is_active
      ORDER BY f.floor_number, r.room_number`,
    [blockId, floorId ?? null],
  );
  return rows.map((r) => ({
    id: r.id, roomNumber: r.room_number, floorNumber: r.floor_number, capacity: r.capacity,
    occupied: Number(r.occupied), reserved: Number(r.reserved), free: Math.max(0, r.capacity - r.occupied - r.reserved),
  }));
}

// ─── Academic departments ───────────────────────────────────────────────────

const cleanAliases = (aliases = []) => [...new Set(aliases.map((a) => String(a).trim()).filter(Boolean))].slice(0, 30);

export async function saveAcademicDepartment(actor, id, input) {
  return withTransaction(async (db) => {
    const { rows: all } = await db.query('SELECT id, name, code, aliases, is_active FROM academic_departments WHERE deleted_at IS NULL');
    const before = id ? all.find((d) => d.id === id) : null;
    if (id && !before) throw ApiError.notFound('Department not found.', 'DEPARTMENT_NOT_FOUND');
    const next = {
      name: input.name?.trim() ?? before?.name,
      code: input.code === undefined ? before?.code ?? null : input.code ? input.code.trim().toUpperCase() : null,
      aliases: input.aliases === undefined ? before?.aliases ?? [] : cleanAliases(input.aliases),
      is_active: input.isActive ?? before?.is_active ?? true,
    };
    if (before && next.name !== before.name) {
      const { rows: used } = await db.query('SELECT 1 FROM student_registry WHERE department = $1 UNION ALL SELECT 1 FROM students WHERE department = $1 LIMIT 1', [before.name]);
      if (used.length) throw ApiError.conflict('Students already use this department name, so it cannot be renamed (it is part of identity verification). Add an alias instead.', 'DEPARTMENT_IN_USE');
    }
    // Every name, code and alias must point at one department only.
    const mine = [next.name, next.code, ...next.aliases].filter(Boolean).map(deptKey);
    for (const other of all.filter((d) => d.id !== id)) {
      const theirs = [other.name, other.code, ...(other.aliases ?? [])].filter(Boolean).map(deptKey);
      const clash = mine.find((k) => theirs.includes(k));
      if (clash) throw ApiError.conflict(`"${[next.name, next.code, ...next.aliases].find((x) => x && deptKey(x) === clash)}" is already used by ${other.name}.`, 'DEPARTMENT_ALIAS_CLASH');
    }
    let saved;
    try {
      saved = id
        ? (await db.query('UPDATE academic_departments SET name = $2, code = $3, aliases = $4, is_active = $5 WHERE id = $1 RETURNING *', [id, next.name, next.code, next.aliases, next.is_active])).rows[0]
        : (await db.query('INSERT INTO academic_departments (name, code, aliases, is_active) VALUES ($1, $2, $3, $4) RETURNING *', [next.name, next.code, next.aliases, next.is_active])).rows[0];
    } catch (err) {
      if (err.code === '23505') throw ApiError.conflict('A department with this name or code already exists.', 'DUPLICATE_DEPARTMENT');
      throw err;
    }
    await recordAdminAction(db, actor, { action: id ? 'academic_department.updated' : 'academic_department.created', entityType: 'academic_department', entityId: saved.id, entityLabel: saved.name, previous: before, next });
    return { id: saved.id, name: saved.name, code: saved.code, aliases: saved.aliases, isActive: saved.is_active };
  });
}
