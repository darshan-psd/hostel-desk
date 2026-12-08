import { FIELDS, FIELD_BY_KEY, REQUIRED_FIELDS, SENSITIVE_FIELDS } from './import.fields.js';
import { similarity } from './import.mapping.js';
import { cellText, NORMALISERS, textCell } from './import.normalize.js';

/**
 * Central import validation. Reference data (hostels, blocks, rooms,
 * departments) and identities are loaded once per run with a handful of
 * batched queries, never per cell. Every row gets field, relationship,
 * duplicate and business-rule checks; nothing invalid is silently skipped.
 */

/** A roster entry whose student has not registered an account yet. */
export const ROSTER_UNREGISTERED = `NOT EXISTS (SELECT 1 FROM students sx WHERE sx.registry_id = sr.id OR sx.register_number = sr.register_number)`;

export const deptKey = (s) => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]/gu, '');
const locKey = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const blockKey = (s) => locKey(s).replace(/^block\s*/, '');
const looseRoom = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function loadReferences(db) {
  const [hostels, blocks, rooms, reservations, departments, schools, faculty, wardenScopes, hods, deans, classMentors] = await Promise.all([
    db.query('SELECT id, name, code, is_active FROM hostels WHERE deleted_at IS NULL'),
    db.query('SELECT id, hostel_id, name, code, is_active FROM blocks WHERE deleted_at IS NULL'),
    db.query(
      `SELECT r.id, r.block_id, f.floor_number, r.room_number, r.capacity, r.is_active AND f.is_active AND f.deleted_at IS NULL AS is_active,
              (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied
         FROM rooms r JOIN floors f ON f.id = r.floor_id WHERE r.deleted_at IS NULL`,
    ),
    db.query(`SELECT sr.id, sr.allocated_room_id FROM student_registry sr WHERE sr.allocated_room_id IS NOT NULL AND sr.is_active AND ${ROSTER_UNREGISTERED}`),
    db.query('SELECT id, name, code, aliases, is_active, school_id FROM academic_departments WHERE deleted_at IS NULL'),
    db.query('SELECT id, name, code FROM schools WHERE deleted_at IS NULL'),
    db.query(`SELECT u.id, u.full_name, u.email, m.role::text AS role, m.employee_code, u.is_active FROM management_staff m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
               WHERE m.role::text IN ('mentor', 'hod', 'dean', 'warden')`),
    db.query('SELECT user_id, hostel_id, block_id FROM management_hostel_scopes'),
    db.query('SELECT department_id, hod_id FROM hod_assignments WHERE ended_at IS NULL'),
    db.query('SELECT school_id, dean_id FROM dean_assignments WHERE ended_at IS NULL'),
    db.query('SELECT department_id, academic_year, section, mentor_id FROM mentor_assignments WHERE ended_at IS NULL AND department_id IS NOT NULL'),
  ]);
  const blockMap = new Map(blocks.rows.map((b) => [b.id, { ...b, rooms: [] }]));
  const hostelList = hostels.rows.map((h) => ({ ...h, blocks: blocks.rows.filter((b) => b.hostel_id === h.id).map((b) => blockMap.get(b.id)) }));
  const roomMap = new Map();
  for (const room of rooms.rows) {
    const block = blockMap.get(room.block_id);
    const hostel = hostelList.find((h) => h.id === block?.hostel_id);
    const full = { ...room, reservedBy: new Set(), block, hostel };
    roomMap.set(room.id, full);
    block?.rooms.push(full);
  }
  for (const r of reservations.rows) roomMap.get(r.allocated_room_id)?.reservedBy.add(r.id);
  return {
    hostels: hostelList, rooms: roomMap, departments: departments.rows, schools: schools.rows, faculty: faculty.rows, wardenScopes: wardenScopes.rows,
    hods: hods.rows, deans: deans.rows, classMentors: classMentors.rows,
  };
}

export const roomLabel = (room) => `${room.hostel?.code ?? '?'} · ${room.block?.name ?? '?'} · Room ${room.room_number}`;

/** Resolve a department name, code or alias to exactly one active department. */
export function resolveDepartment(text, departments) {
  const k = deptKey(text);
  const hits = departments.filter((d) => [d.name, d.code, ...(d.aliases ?? [])].some((v) => v && deptKey(v) === k));
  const unique = [...new Map(hits.map((d) => [d.id, d])).values()];
  if (unique.length > 1) {
    return { error: { code: 'ambiguous_department', message: `"${text}" matches more than one department: ${unique.map((d) => d.name).join(', ')}.`, suggestion: 'Use the full department name.' } };
  }
  if (!unique.length) {
    const best = departments.filter((d) => d.is_active).map((d) => ({ d, s: similarity(deptKey(text), deptKey(d.name)) })).sort((a, b) => b.s - a.s)[0];
    return { error: { code: 'unknown_department', message: `Department "${text}" is not in the department list.`,
      suggestion: best?.s >= 0.5 ? `Did you mean "${best.d.name}"? Otherwise ask an administrator to add the department or alias.` : 'Ask an administrator to add the department or alias.' } };
  }
  if (!unique[0].is_active) return { error: { code: 'inactive_department', message: `Department "${unique[0].name}" is inactive.` } };
  return { department: unique[0] };
}

const FACULTY_LABELS = { mentor: 'mentor', hod: 'HOD', dean: 'dean', warden: 'hostel warden' };

/** Resolve an employee ID, email or exact name to one active account with the given role. Similar names are never guessed. */
export function resolveFaculty(text, role, refs) {
  const key = locKey(text);
  const people = refs.faculty.filter((f) => f.role === role);
  const exact = people.filter((f) => locKey(f.employee_code) === key || locKey(f.email) === key);
  const hits = exact.length ? exact : people.filter((f) => locKey(f.full_name) === key);
  const label = FACULTY_LABELS[role];
  if (hits.length > 1) return { error: { code: 'ambiguous_faculty', message: `"${text}" matches more than one ${label}.`, suggestion: `Use the employee ID: ${hits.map((f) => f.employee_code).join(' or ')}.` } };
  if (!hits.length) return { error: { code: 'unknown_faculty', message: `No ${label} account matches "${text}".`, suggestion: 'Use the employee ID, email or exact name of an existing account.' } };
  if (!hits[0].is_active) return { error: { code: 'inactive_faculty', message: `The ${label} account of ${hits[0].full_name} is inactive.` } };
  return { person: hits[0] };
}

/** Check the outpass columns against the faculty assignments. Only the mentor is written by the import. */
function checkAuthorities({ normalized, resolved, refs, add }) {
  const department = refs.departments.find((d) => d.id === resolved.departmentId);
  const nameOf = (id) => refs.faculty.find((f) => f.id === id)?.full_name;
  const find = (role) => {
    if (!normalized[role]) return null;
    const { person, error } = resolveFaculty(normalized[role], role, refs);
    if (error) add(role, error.code, 'error', error.message, error.suggestion);
    return person ?? null;
  };
  if (normalized.school) {
    const school = refs.schools.find((s) => [s.name, s.code].some((v) => deptKey(v) === deptKey(normalized.school)));
    if (!school) add('school', 'unknown_school', 'error', `School "${normalized.school}" does not exist.`, 'Add it under Faculty Assignments, or correct the name.');
    else if (department && department.school_id !== school.id) {
      add('school', 'school_mismatch', 'error', `${department.name} does not belong to ${school.name}.`, 'Correct the row, or move the department under Faculty Assignments.');
    }
  }
  const compare = (role, person, expected, scope) => {
    if (!person || !department || person.id === expected) return;
    add(role, 'authority_mismatch', 'error', expected ? `The ${FACULTY_LABELS[role]} of ${scope} is ${nameOf(expected)}, not ${person.full_name}.` : `${scope} has no ${FACULTY_LABELS[role]} assigned.`,
      'Correct the row, or change the assignment under Faculty Assignments.');
  };
  compare('hod', find('hod'), refs.hods.find((h) => h.department_id === department?.id)?.hod_id, department?.name);
  const dean = refs.deans.find((d) => d.school_id !== null && d.school_id === department?.school_id) ?? refs.deans.find((d) => d.school_id === null);
  compare('dean', find('dean'), dean?.dean_id, department?.name);
  const warden = find('warden');
  if (warden && !resolved.roomId) add('warden', 'warden_not_checked', 'warning', 'The warden cannot be checked without a room. Wardens are assigned by hostel.');
  else if (warden && !refs.wardenScopes.some((s) => s.user_id === warden.id && s.hostel_id === resolved.hostelId && (s.block_id === null || s.block_id === resolved.blockId))) {
    add('warden', 'authority_mismatch', 'error', `${warden.full_name} is not a warden of ${resolved.room}.`, 'Correct the row, or change the warden’s hostels under Management Users.');
  }
  const mentor = find('mentor');
  if (mentor) {
    const classes = refs.classMentors.filter((c) => c.department_id === department?.id && c.academic_year === normalized.academic_year);
    const own = classes.find((c) => c.section && c.section === normalized.section) ?? classes.find((c) => !c.section);
    Object.assign(resolved, { mentorId: mentor.id, mentor: mentor.full_name, classMentorId: own?.mentor_id ?? null });
  }
}

/**
 * Hostel → block (within that hostel) → room (within that block) → optional floor check.
 * Never matches a room by its number alone across hostels or blocks.
 */
export function resolveLocation({ hostel, block, floor, room_number: roomNumber }, refs, { hostelAliases = {} } = {}) {
  const issues = [];
  const err = (field, code, message, suggestion) => issues.push({ field, code, severity: 'error', message, ...(suggestion ? { suggestion } : {}) });
  const aliasCode = Object.entries(hostelAliases).find(([alias]) => locKey(alias) === locKey(hostel))?.[1];
  const h = refs.hostels.find((x) => x.code === String(aliasCode ?? hostel).toUpperCase() || locKey(x.name) === locKey(hostel));
  if (!h) {
    err('hostel', 'unknown_hostel', `Hostel "${hostel}" does not exist.`, `Use one of: ${refs.hostels.filter((x) => x.is_active).map((x) => x.code).join(', ')}.`);
    return { issues };
  }
  if (!h.is_active) {
    err('hostel', 'inactive_hostel', `Hostel ${h.code} is inactive.`);
    return { issues };
  }
  let b = null;
  if (block !== null && block !== undefined) {
    b = h.blocks.find((x) => locKey(x.code) === locKey(block) || locKey(x.name) === locKey(block) || blockKey(x.name) === blockKey(block) || locKey(x.code) === blockKey(block));
    if (!b) {
      err('block', 'unknown_block', `Block "${block}" does not exist in ${h.code}.`, `Blocks in ${h.code}: ${h.blocks.map((x) => x.name).join(', ') || 'none'}.`);
      return { issues };
    }
  } else {
    const active = h.blocks.filter((x) => x.is_active);
    if (active.length === 1) b = active[0];
    else {
      err('block', 'block_required', `${h.code} has ${active.length} blocks; the block is needed to find the room.`);
      return { issues };
    }
  }
  if (!b.is_active) {
    err('block', 'inactive_block', `Block ${b.name} in ${h.code} is inactive.`);
    return { issues };
  }
  let r = b.rooms.find((x) => x.room_number === roomNumber);
  const warnings = [];
  if (!r) {
    const loose = b.rooms.filter((x) => looseRoom(x.room_number) === looseRoom(roomNumber));
    if (loose.length === 1) {
      [r] = loose;
      warnings.push({ field: 'room_number', code: 'room_matched_loosely', severity: 'warning', message: `Room "${roomNumber}" matched room ${r.room_number}.` });
    }
  }
  if (!r) {
    err('room_number', 'unknown_room', `Room ${roomNumber} does not exist in ${h.code} · ${b.name}.`, 'Check the hostel, block and room number.');
    return { issues };
  }
  if (!r.is_active) {
    err('room_number', 'inactive_room', `${roomLabel(r)} is inactive.`);
    return { issues };
  }
  if (floor !== null && floor !== undefined && Number(floor) !== r.floor_number) {
    err('floor', 'floor_mismatch', `${roomLabel(r)} is on floor ${r.floor_number}, not ${floor}.`);
    return { issues };
  }
  return { room: r, issues: warnings };
}

/** Existing roster entries, student accounts and any user owning the given register numbers or emails. */
export async function loadIdentities(db, registerNumbers, emails) {
  const [roster, accounts] = await Promise.all([
    db.query(
      `SELECT sr.id, sr.register_number, sr.full_name, sr.email, sr.mobile, sr.alternate_mobile, sr.department, sr.academic_year,
              sr.course, sr.batch, sr.section, sr.admission_date, sr.expected_graduation_date, sr.allocated_room_id, sr.bed_number, sr.is_active, sr.source,
              (SELECT ma.mentor_id FROM mentor_assignments ma WHERE ma.registry_id = sr.id AND ma.ended_at IS NULL) AS mentor_id
         FROM student_registry sr WHERE sr.register_number = ANY($1::text[]) OR sr.email = ANY($2::text[])`,
      [registerNumbers, emails],
    ),
    db.query(
      `SELECT u.id, u.role, u.email, u.full_name, u.mobile, s.register_number, s.registry_id, s.department, s.academic_year, s.course,
              s.batch, s.section, s.admission_date, s.expected_graduation_date, s.alternate_mobile, s.bed_number, ra.room_id,
              (SELECT v.mentor_id FROM student_outpass_authorities v WHERE v.student_id = s.user_id AND v.mentor_source = 'student') AS mentor_id
         FROM users u
         LEFT JOIN students s ON s.user_id = u.id
         LEFT JOIN room_assignments ra ON ra.student_id = u.id AND ra.vacated_at IS NULL
        WHERE u.deleted_at IS NULL AND (u.email = ANY($2::text[]) OR s.register_number = ANY($1::text[]))`,
      [registerNumbers, emails],
    ),
  ]);
  const by = (rows, k) => new Map(rows.filter((r) => r[k]).map((r) => [r[k], r]));
  return {
    rosterByReg: by(roster.rows, 'register_number'),
    rosterByEmail: by(roster.rows, 'email'),
    accountByReg: by(accounts.rows.filter((a) => a.role === 'student'), 'register_number'),
    userByEmail: by(accounts.rows, 'email'),
  };
}

/** Normalise one row from its mapped cells and administrator overrides. */
export function normaliseRow(row, columns, settings) {
  const normalized = {};
  const original = {};
  const issues = [];
  for (const field of FIELDS) {
    const hasOverride = Object.hasOwn(row.overrides ?? {}, field.key);
    if (!hasOverride && columns[field.key] === undefined) continue;
    const cell = hasOverride ? textCell(row.overrides[field.key]) : row.raw?.[columns[field.key]] ?? null;
    const out = NORMALISERS[field.type](cell, { max: field.max, graduationMonthDay: settings.graduationMonthDay });
    // The spreadsheet value is always kept as the original, even after a correction.
    original[field.key] = columns[field.key] !== undefined ? cellText(row.raw?.[columns[field.key]]) : '';
    if (out.value !== null && out.value !== undefined) normalized[field.key] = out.value;
    for (const i of out.issues) issues.push({ field: field.key, ...i, original: out.display, corrected: hasOverride || undefined });
  }
  return { normalized, original, issues };
}

const CURRENT = {
  full_name: (r, a) => a?.full_name ?? r?.full_name,
  email: (r, a) => a?.email ?? r?.email,
  mobile: (r, a) => a?.mobile ?? r?.mobile,
  alternate_mobile: (r, a) => (a ? a.alternate_mobile : r?.alternate_mobile),
  department: (r, a) => a?.department ?? r?.department,
  academic_year: (r, a) => a?.academic_year ?? r?.academic_year,
  course: (r, a) => (a ? a.course : r?.course),
  batch: (r, a) => (a ? a.batch : r?.batch),
  section: (r, a) => (a ? a.section : r?.section),
  admission_date: (r, a) => (a ? a.admission_date : r?.admission_date),
  expected_graduation: (r, a) => (a ? a.expected_graduation_date : r?.expected_graduation_date),
  bed_number: (r, a) => (a ? a.bed_number : r?.bed_number),
  room: (r, a) => (a ? a.room_id : r?.allocated_room_id) ?? null,
  // The student's own mentor assignment; a class mentor is not a property of the student.
  mentor: (r, a) => (a ? a.mentor_id : r?.mentor_id) ?? null,
};

/**
 * Validate every row of a session.
 * @param {object} p
 * @param {Array<{ id, row_number, raw, overrides, excluded, status, changes }>} p.rows
 * @param {Record<string, number>} p.columns field → column index
 * @param {Record<number, string>} p.headers column index → header text
 * @param {'skip'|'update'|'strict_new'} p.mode
 */
export function validateRows({ rows, columns, headers, mode, settings, refs, identities }) {
  const columnOf = (field) => (columns[field] !== undefined ? headers[columns[field]] || `Column ${columns[field] + 1}` : field === 'room' ? headers[columns.room_number] : null);
  const firstReg = new Map();
  const emailRegs = new Map();
  const prepared = rows.map((row) => {
    if (['imported', 'updated'].includes(row.status)) return { row, frozen: true };
    const n = normaliseRow(row, columns, settings);
    if (!row.excluded) {
      if (n.normalized.register_number && !firstReg.has(n.normalized.register_number)) firstReg.set(n.normalized.register_number, row.row_number);
      if (n.normalized.email) emailRegs.set(n.normalized.email, new Set([...(emailRegs.get(n.normalized.email) ?? []), n.normalized.register_number ?? `row${row.row_number}`]));
    }
    return { row, ...n };
  });

  const inFileByRoom = new Map();
  return prepared.map((p) => {
    const { row } = p;
    if (p.frozen) return { id: row.id, unchanged: true };
    const { normalized } = p;
    const issues = [...p.issues];
    const add = (field, code, severity, message, suggestion) => issues.push({ field, code, severity, message, ...(suggestion ? { suggestion } : {}), original: p.original[field] });
    const resolved = {};

    for (const field of REQUIRED_FIELDS) {
      if (normalized[field] === undefined && !issues.some((i) => i.field === field && i.severity === 'error')) {
        add(field, 'required', 'error', `${FIELD_BY_KEY[field].label} is required.`);
      }
    }
    if (/^\s*sample student/i.test(p.original.full_name ?? '') && /@example\.com\s*$/i.test(p.original.email ?? '')) {
      add('full_name', 'sample_row', 'error', 'This is an example row from the template.', 'Delete the example rows before importing.');
    }
    if (normalized.department) {
      const d = resolveDepartment(normalized.department, refs.departments);
      if (d.error) add('department', d.error.code, 'error', d.error.message, d.error.suggestion);
      else {
        resolved.departmentId = d.department.id;
        resolved.department = d.department.name;
        if (d.department.name !== normalized.department) add('department', 'department_mapped', 'info', `"${normalized.department}" → ${d.department.name}.`);
      }
    }
    const loc = ['hostel', 'block', 'floor', 'room_number'].filter((f) => normalized[f] !== undefined);
    const locErrors = issues.some((i) => ['hostel', 'block', 'floor', 'room_number'].includes(i.field) && i.severity === 'error');
    if (loc.length && !locErrors) {
      if (normalized.hostel === undefined) add('hostel', 'incomplete_location', 'error', 'Hostel is required when a block or room is given.');
      else if (normalized.room_number === undefined) add('room_number', 'incomplete_location', 'error', 'Room number is required when a hostel is given.');
      else {
        const l = resolveLocation(normalized, refs, settings);
        issues.push(...l.issues.map((i) => ({ ...i, original: p.original[i.field] })));
        if (l.room) Object.assign(resolved, { roomId: l.room.id, room: roomLabel(l.room), hostelId: l.room.hostel.id, blockId: l.room.block.id });
      }
    } else if (!loc.length) {
      add('room_number', 'no_room', settings.requireRoom ? 'error' : 'warning',
        settings.requireRoom ? 'A room allocation is required.' : 'No room allocated; the student will choose a room when registering by QR.');
    }

    checkAuthorities({ normalized, resolved, refs, add });

    // ─── Duplicates and identity ───
    const reg = normalized.register_number;
    const email = normalized.email;
    let action = 'create';
    let matchRegistryId = null;
    let matchUserId = null;
    const changes = {};
    if (reg && firstReg.get(reg) !== row.row_number && !row.excluded) {
      add('register_number', 'duplicate_in_file', 'error', `Same register number as row ${firstReg.get(reg)}.`, 'Remove or exclude the repeated row.');
    }
    if (email && (emailRegs.get(email)?.size ?? 0) > 1 && !row.excluded) {
      add('email', 'duplicate_email_in_file', 'error', 'The same email is used for different students in this file.');
    }
    if (reg) {
      const roster = identities.rosterByReg.get(reg);
      const account = identities.accountByReg.get(reg);
      const identity = { registryId: roster?.id ?? account?.registry_id ?? null, userId: account?.id ?? null };
      const emailRoster = email ? identities.rosterByEmail.get(email) : null;
      const emailUser = email ? identities.userByEmail.get(email) : null;
      const otherRoster = emailRoster && emailRoster.id !== identity.registryId && emailRoster.register_number !== reg;
      const otherUser = emailUser && emailUser.id !== identity.userId;
      if (otherRoster || otherUser) {
        const owner = otherRoster ? `student ${emailRoster.register_number}` : emailUser.role === 'student' ? `student ${emailUser.register_number ?? ''}`.trim() : 'a staff or management account';
        add('email', roster || account ? 'identity_conflict' : 'email_in_use', 'error',
          roster || account ? `Register number ${reg} exists, but this email belongs to ${owner}.` : `This email already belongs to ${owner}.`,
          'Check both records; the import will not merge different students.');
      }
      if (roster || account) {
        matchRegistryId = identity.registryId;
        matchUserId = identity.userId;
        if (mode === 'strict_new') add('register_number', 'already_exists', 'error', `Register number ${reg} already exists.`, 'Strict mode imports new students only.');
        else if (mode === 'skip') action = 'skip';
        else {
          action = 'update';
          const incoming = { ...normalized, department: resolved.department ?? normalized.department, expected_graduation: normalized.expected_graduation, room: resolved.roomId, mentor: resolved.mentorId };
          for (const field of Object.keys(CURRENT)) {
            if (incoming[field] === undefined || incoming[field] === null) continue; // empty cells never overwrite
            const current = CURRENT[field](roster, account) ?? null;
            const cur = current instanceof Date ? current.toISOString().slice(0, 10) : current;
            if (String(cur ?? '') === String(incoming[field])) continue;
            // Naming the class mentor needs no individual assignment.
            if (field === 'mentor' && cur === null && resolved.classMentorId === incoming.mentor) continue;
            const sensitive = SENSITIVE_FIELDS.includes(field);
            changes[field] = { current: cur, incoming: incoming[field], sensitive, approved: sensitive ? Boolean(row.changes?.[field]?.approved) : true };
          }
          if (!Object.keys(changes).length) action = 'skip';
          for (const [field, c] of Object.entries(changes)) {
            if (c.sensitive && !c.approved) add(field === 'room' ? 'room_number' : field, 'approval_required', 'warning', `Changing ${field === 'room' ? 'the room' : FIELD_BY_KEY[field].label.toLowerCase()} needs approval; it is kept unchanged unless approved.`);
          }
        }
      }
    }

    // ─── Room capacity (rows in file order) ───
    const usesRoom = resolved.roomId && !row.excluded && (action === 'create' || (action === 'update' && changes.room?.approved));
    if (usesRoom) {
      const room = refs.rooms.get(resolved.roomId);
      const reserved = [...room.reservedBy].filter((id) => id !== matchRegistryId).length;
      const taken = Number(room.occupied) + reserved + (inFileByRoom.get(room.id) ?? 0);
      if (taken >= room.capacity) {
        add('room_number', 'room_full', 'error', `${roomLabel(room)} is full (${room.capacity} beds, ${Number(room.occupied)} occupied, ${reserved + (inFileByRoom.get(room.id) ?? 0)} reserved).`, 'Choose another room.');
      } else inFileByRoom.set(room.id, (inFileByRoom.get(room.id) ?? 0) + 1);
    }

    for (const i of issues) {
      i.column = i.field === 'room' ? columnOf('room_number') : columnOf(i.field);
      i.normalized = i.field && normalized[i.field] !== undefined && String(normalized[i.field]) !== i.original ? normalized[i.field] : undefined;
    }
    const errors = issues.filter((i) => i.severity === 'error');
    let status;
    if (row.excluded) status = 'excluded';
    else if (errors.some((i) => ['identity_conflict', 'email_in_use'].includes(i.code))) status = 'conflict';
    else if (errors.some((i) => ['duplicate_in_file', 'already_exists', 'duplicate_email_in_file'].includes(i.code))) status = 'duplicate';
    else if (errors.length) status = 'invalid';
    else if (action === 'skip') status = 'existing';
    else if (action === 'update') status = 'update';
    else status = issues.some((i) => i.severity === 'warning') ? 'warning' : 'ready';
    return {
      id: row.id,
      status,
      action: errors.length || row.excluded ? null : action,
      normalized: { ...normalized, ...(resolved.department ? { department: resolved.department } : {}) },
      original: p.original,
      resolved,
      issues,
      changes,
      matchRegistryId,
      matchUserId,
    };
  });
}

export const BLOCKING_STATUSES = Object.freeze(['invalid', 'duplicate', 'conflict', 'pending']);

/** Counts for the validation summary. */
export function summarise(rows) {
  const count = (fn) => rows.filter(fn).length;
  const hasCode = (r, codes) => (r.issues ?? []).some((i) => i.severity === 'error' && codes.includes(i.code));
  return {
    total: rows.length,
    ready: count((r) => r.status === 'ready'),
    warning: count((r) => r.status === 'warning'),
    invalid: count((r) => r.status === 'invalid'),
    duplicate: count((r) => r.status === 'duplicate'),
    conflict: count((r) => r.status === 'conflict'),
    existing: count((r) => r.status === 'existing'),
    update: count((r) => r.status === 'update'),
    excluded: count((r) => r.status === 'excluded'),
    imported: count((r) => r.status === 'imported'),
    updated: count((r) => r.status === 'updated'),
    failed: count((r) => r.status === 'failed'),
    skipped: count((r) => r.status === 'skipped'),
    missingRequired: count((r) => hasCode(r, ['required'])),
    invalidRooms: count((r) => hasCode(r, ['unknown_room', 'unknown_block', 'unknown_hostel', 'room_full', 'inactive_room', 'inactive_block', 'inactive_hostel', 'floor_mismatch', 'block_required', 'incomplete_location'])),
    unresolvedDepartments: count((r) => hasCode(r, ['unknown_department', 'ambiguous_department', 'inactive_department'])),
    unresolvedFaculty: count((r) => hasCode(r, ['unknown_faculty', 'ambiguous_faculty', 'inactive_faculty', 'authority_mismatch', 'unknown_school', 'school_mismatch'])),
    readyToImport: count((r) => ['ready', 'warning', 'update'].includes(r.status)),
  };
}
