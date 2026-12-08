import crypto from 'node:crypto';
import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { saveFile, removeFile, fileExists } from '../../integrations/storage/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { clearSettingsCache, getStudentImportSettings, saveSetting } from '../settings/settings.service.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { assignTarget } from '../outpass/outpass.admin.service.js';
import { transferPending } from '../outpass/outpass.approvals.js';
import { auditConfig } from '../outpass/outpass.audit.js';
import { LEVELS } from '../outpass/outpass.constants.js';
import { FIELD_BY_KEY } from './import.fields.js';
import { applyManualMapping, autoMap, checkMapping, finalFieldColumns } from './import.mapping.js';
import { detectFileType, defaultSheet, extractSheet, listSheets, readWorkbook } from './import.parse.js';
import { BLOCKING_STATUSES, loadIdentities, loadReferences, roomLabel, summarise, validateRows } from './import.validate.js';

/**
 * Student bulk import sessions. The database (not the browser) is the source of
 * truth at every step: upload → sheet → mapping → validation → corrections →
 * confirm → background import → history. Nothing is written to student records
 * before confirmation, and confirmation re-validates everything on the server.
 */

export const HARD_MAX_FILE_MB = 20;
export const HARD_MAX_ROWS = 10_000;
const FINAL = ['completed', 'completed_with_errors', 'failed', 'cancelled', 'expired'];
const STALE_MINUTES = 15;
const MAX_ATTEMPTS = 3;

export async function getImportSettings() {
  const s = await getStudentImportSettings();
  return {
    ...s,
    maxFileMb: Math.min(Number(s.maxFileMb) || 5, HARD_MAX_FILE_MB),
    maxRows: Math.min(Number(s.maxRows) || 5000, HARD_MAX_ROWS),
  };
}

export async function updateImportSettings(actor, input) {
  const current = await getImportSettings();
  const next = { ...current, ...input };
  await withTransaction(async (db) => {
    await saveSetting(db, 'students.import', next, 'Student bulk import settings', actor.id);
    await recordAdminAction(db, actor, { action: 'settings.student_import_updated', entityType: 'setting', entityLabel: 'students.import', previous: current, next });
  });
  clearSettingsCache();
  return getImportSettings();
}

// ─── Loading ────────────────────────────────────────────────────────────────

async function loadSession(id, db = pool, { lock = false } = {}) {
  const { rows } = await db.query(`SELECT * FROM student_import_sessions WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw ApiError.notFound('Import not found.', 'IMPORT_NOT_FOUND');
  return rows[0];
}

function assertEditable(session) {
  if (session.status === 'processing') throw ApiError.conflict('This import is running.', 'IMPORT_RUNNING');
  if (FINAL.includes(session.status) && session.status !== 'failed') throw ApiError.conflict(`This import is ${session.status.replace(/_/g, ' ')}.`, 'IMPORT_CLOSED');
  if (new Date(session.expires_at) < new Date()) throw ApiError.conflict('This import session has expired. Upload the file again.', 'IMPORT_EXPIRED');
}

function toSessionDto(s, users = {}) {
  return {
    id: s.id,
    fileName: s.file_name,
    fileType: s.file_type,
    fileSize: s.file_size,
    sheets: s.sheets,
    sheetName: s.sheet_name,
    headerRow: s.header_row,
    headers: s.headers,
    mapping: s.mapping,
    mappingCheck: s.mapping?.length ? checkMapping(s.mapping, new Set(s.headers.filter((h) => h.samples?.length).map((h) => h.index))) : null,
    duplicateMode: s.duplicate_mode,
    importMode: s.import_mode,
    status: s.status,
    summary: s.summary,
    counts: {
      total: s.total_rows, imported: s.imported_rows, updated: s.updated_rows,
      duplicates: s.duplicate_rows, skipped: s.skipped_rows, failed: s.failed_rows,
    },
    errorMessage: s.error_message,
    uploadedBy: users.uploaded ?? s.uploaded_by_name ?? null,
    confirmedBy: users.confirmed ?? s.confirmed_by_name ?? null,
    createdAt: s.created_at,
    validatedAt: s.validated_at,
    confirmedAt: s.confirmed_at,
    startedAt: s.started_at,
    finishedAt: s.finished_at,
    expiresAt: s.expires_at,
    durationMs: s.started_at && s.finished_at ? new Date(s.finished_at) - new Date(s.started_at) : null,
    fileAvailable: Boolean(s.file_path),
  };
}

const SESSION_SELECT = `SELECT s.*, up.full_name AS uploaded_by_name, cb.full_name AS confirmed_by_name
  FROM student_import_sessions s
  LEFT JOIN users up ON up.id = s.uploaded_by
  LEFT JOIN users cb ON cb.id = s.confirmed_by`;

export async function getSession(id) {
  const { rows } = await pool.query(`${SESSION_SELECT} WHERE s.id = $1`, [id]);
  if (!rows[0]) throw ApiError.notFound('Import not found.', 'IMPORT_NOT_FOUND');
  return toSessionDto(rows[0]);
}

export async function listSessions(query) {
  const page = pagination(query, 20);
  const params = [];
  const where = [];
  if (query.status) {
    params.push(query.status);
    where.push(`s.status = $${params.length}`);
  }
  params.push(page.pageSize, page.offset);
  const { rows } = await pool.query(
    `${SESSION_SELECT.replace('SELECT s.*', 'SELECT count(*) OVER () AS total_count, s.*')}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY s.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { items: rows.map((r) => toSessionDto(r)), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

// ─── Upload, sheet and mapping ──────────────────────────────────────────────

async function readStoredFile(session) {
  if (!session.file_path || !(await fileExists(session.file_path))) {
    throw ApiError.conflict('The uploaded file is no longer available. Upload it again.', 'FILE_GONE');
  }
  return fsp.readFile(path.resolve(env.uploadDir, session.file_path));
}

async function insertRows(db, sessionId, rows) {
  await db.query('DELETE FROM student_import_rows WHERE session_id = $1', [sessionId]);
  for (let i = 0; i < rows.length; i += 1000) {
    const chunk = rows.slice(i, i + 1000).map((r) => ({ row_number: r.rowNumber, raw: r.raw }));
    await db.query(
      `INSERT INTO student_import_rows (session_id, row_number, raw)
       SELECT $1, x.row_number, x.raw FROM jsonb_to_recordset($2::jsonb) AS x(row_number int, raw jsonb)`,
      [sessionId, JSON.stringify(chunk)],
    );
  }
}

function extract(workbook, sheetName, headerRow, settings) {
  const sheet = extractSheet(workbook, sheetName, { headerRow, maxRows: settings.maxRows, rollNumberIsRegisterNumber: settings.rollNumberIsRegisterNumber });
  const mapping = autoMap(sheet.headers, { rollNumberIsRegisterNumber: settings.rollNumberIsRegisterNumber });
  return { ...sheet, mapping };
}

/** Step 2: receive and parse a file. Nothing is written to student records. */
export async function createSession(actor, file) {
  const settings = await getImportSettings();
  if (!file) throw ApiError.validation('Choose a file to upload.', { file: 'Choose a file to upload' });
  if (file.size > settings.maxFileMb * 1024 * 1024) {
    throw new ApiError(422, `The file is larger than ${settings.maxFileMb} MB.`, { code: 'FILE_TOO_LARGE', details: { fields: { file: `Maximum ${settings.maxFileMb} MB` } } });
  }
  const fileName = path.basename(String(file.originalname ?? 'upload')).replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200);
  const fileType = detectFileType(file.buffer, fileName);
  const workbook = readWorkbook(file.buffer, fileType, settings);
  const sheets = listSheets(workbook);
  const sheetName = defaultSheet(sheets);
  const parsed = extract(workbook, sheetName, null, settings);
  const key = await saveFile(file.buffer, { prefix: 'imports', ext: fileType });
  const id = crypto.randomUUID();
  try {
    await withTransaction(async (db) => {
      await db.query(
        `INSERT INTO student_import_sessions (id, file_name, file_type, file_size, file_hash, file_path, sheets, sheet_name, header_row,
                                              headers, mapping, status, total_rows, uploaded_by, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'mapping_required',$12,$13, now() + make_interval(hours => $14))`,
        [id, fileName, fileType, file.size, crypto.createHash('sha256').update(file.buffer).digest('hex'), key, JSON.stringify(sheets),
          sheetName, parsed.headerRow, JSON.stringify(parsed.headers), JSON.stringify(parsed.mapping), parsed.rows.length, actor.id, settings.sessionHours],
      );
      await insertRows(db, id, parsed.rows);
      await recordAdminAction(db, actor, { action: 'students.import_uploaded', entityType: 'student_import', entityId: id, entityLabel: fileName, next: { rows: parsed.rows.length, sheet: sheetName } });
    });
  } catch (err) {
    await removeFile(key);
    throw err;
  }
  return getSession(id);
}

/** Step 3: choose another worksheet or header row. */
export async function selectSheet(actor, id, { sheetName, headerRow }) {
  const settings = await getImportSettings();
  const session = await loadSession(id);
  assertEditable(session);
  const workbook = readWorkbook(await readStoredFile(session), session.file_type, settings);
  const parsed = extract(workbook, sheetName, headerRow ?? null, settings);
  await withTransaction(async (db) => {
    await db.query(
      `UPDATE student_import_sessions SET sheet_name = $2, header_row = $3, headers = $4, mapping = $5, total_rows = $6,
              status = 'mapping_required', summary = '{}', validated_at = NULL, error_message = NULL WHERE id = $1`,
      [id, sheetName, parsed.headerRow, JSON.stringify(parsed.headers), JSON.stringify(parsed.mapping), parsed.rows.length],
    );
    await insertRows(db, id, parsed.rows);
  });
  return getSession(id);
}

/**
 * Step 4: apply manual mapping choices and the duplicate mode. When the mapping
 * is complete and conflict-free the session is validated straight away.
 */
export async function saveMapping(actor, id, { choices = [], duplicateMode }) {
  const session = await loadSession(id);
  assertEditable(session);
  const indexes = new Set(session.headers.map((h) => h.index));
  if (choices.some((c) => !indexes.has(c.index))) throw ApiError.validation('Unknown column.', { choices: 'A column does not exist in this sheet' });
  const settings = await getImportSettings();
  const mapping = applyManualMapping(session.mapping, choices, session.headers, { rollNumberIsRegisterNumber: settings.rollNumberIsRegisterNumber });
  const check = checkMapping(mapping);
  await pool.query(
    `UPDATE student_import_sessions SET mapping = $2, duplicate_mode = COALESCE($3, duplicate_mode),
            status = 'mapping_required', summary = '{}', validated_at = NULL WHERE id = $1`,
    [id, JSON.stringify(mapping), duplicateMode ?? null],
  );
  if (check.ok) await validateSession(id);
  return getSession(id);
}

// ─── Validation ─────────────────────────────────────────────────────────────

async function writeResults(db, results) {
  const changed = results.filter((r) => !r.unchanged);
  for (let i = 0; i < changed.length; i += 1000) {
    const chunk = changed.slice(i, i + 1000).map((r) => ({
      id: r.id, status: r.status, action: r.action, normalized: r.normalized, resolved: { ...r.resolved, original: r.original },
      issues: r.issues, changes: r.changes, match_registry_id: r.matchRegistryId, match_user_id: r.matchUserId,
    }));
    await db.query(
      `UPDATE student_import_rows t
          SET status = x.status, action = x.action, normalized = x.normalized, resolved = x.resolved, issues = x.issues,
              changes = x.changes, match_registry_id = x.match_registry_id, match_user_id = x.match_user_id
         FROM jsonb_to_recordset($1::jsonb) AS x(id int, status text, action text, normalized jsonb, resolved jsonb, issues jsonb,
                                                  changes jsonb, match_registry_id int, match_user_id int)
        WHERE t.id = x.id`,
      [JSON.stringify(chunk)],
    );
  }
}

/** Validate every row of a session against current data (inside `db` when given). */
export async function runValidation(session, db) {
  const settings = await getImportSettings();
  const columns = finalFieldColumns(session.mapping);
  const headers = Object.fromEntries(session.headers.map((h) => [h.index, h.header]));
  const { rows } = await db.query(
    'SELECT id, row_number, raw, overrides, excluded, status, changes FROM student_import_rows WHERE session_id = $1 ORDER BY row_number',
    [session.id],
  );
  // Candidate identifiers for the batched identity lookup (normalisation happens again inside validateRows).
  const regs = new Set();
  const emails = new Set();
  for (const row of rows) {
    const reg = row.overrides?.register_number ?? row.raw?.[columns.register_number]?.w ?? row.raw?.[columns.register_number]?.v;
    const email = row.overrides?.email ?? row.raw?.[columns.email]?.v;
    if (reg !== undefined && reg !== null) regs.add(String(reg).trim().toUpperCase());
    if (typeof email === 'string') emails.add(email.trim().toLowerCase());
  }
  const [refs, identities] = await Promise.all([loadReferences(db), loadIdentities(db, [...regs], [...emails])]);
  const results = validateRows({ rows, columns, headers, mode: session.duplicate_mode, settings, refs, identities });
  for (const r of results) {
    if (r.changes?.room) {
      const cur = refs.rooms.get(Number(r.changes.room.current));
      const inc = refs.rooms.get(Number(r.changes.room.incoming));
      r.changes.room.currentLabel = cur ? roomLabel(cur) : null;
      r.changes.room.incomingLabel = inc ? roomLabel(inc) : null;
    }
    if (r.changes?.mentor) {
      const name = (id) => refs.faculty.find((f) => f.id === Number(id))?.full_name ?? null;
      r.changes.mentor.currentLabel = name(r.changes.mentor.current);
      r.changes.mentor.incomingLabel = name(r.changes.mentor.incoming);
    }
  }
  await writeResults(db, results);
  const merged = rows.map((row) => {
    const r = results.find((x) => x.id === row.id);
    return r.unchanged ? { status: row.status, issues: [] } : r;
  });
  return { results, summary: summarise(merged), refs };
}

export async function validateSession(id) {
  const session = await loadSession(id);
  assertEditable(session);
  if (!checkMapping(session.mapping).ok) throw ApiError.conflict('Finish the column mapping first.', 'MAPPING_INCOMPLETE');
  await pool.query("UPDATE student_import_sessions SET status = 'validating' WHERE id = $1", [id]);
  try {
    const { summary } = await runValidation(session, pool);
    await pool.query(
      `UPDATE student_import_sessions SET status = 'ready', summary = $2, validated_at = now(), error_message = NULL,
              duplicate_rows = $3 WHERE id = $1`,
      [id, JSON.stringify(summary), summary.duplicate + summary.existing],
    );
  } catch (err) {
    await pool.query("UPDATE student_import_sessions SET status = 'mapping_required' WHERE id = $1 AND status = 'validating'", [id]);
    throw err;
  }
  return getSession(id);
}

const ROW_FILTERS = {
  attention: "status IN ('invalid','duplicate','conflict','warning','update')",
  errors: "status IN ('invalid','duplicate','conflict')",
};

export async function listRows(id, query) {
  await loadSession(id);
  const page = pagination(query, 20);
  const params = [id];
  const where = ['session_id = $1'];
  if (query.status && ROW_FILTERS[query.status]) where.push(ROW_FILTERS[query.status]);
  else if (query.status) {
    params.push(query.status.split(','));
    where.push(`status = ANY($${params.length}::text[])`);
  }
  if (query.search) {
    params.push(likePattern(query.search.toLowerCase()), query.search.trim());
    where.push(`(lower(normalized::text) LIKE $${params.length - 1} OR row_number::text = $${params.length})`);
  }
  if (query.rowId) {
    params.push(query.rowId);
    where.push(`id = $${params.length}`);
  }
  params.push(page.pageSize, page.offset);
  const { rows } = await pool.query(
    `SELECT count(*) OVER () AS total_count, id, row_number, raw, overrides, normalized, resolved, issues, status, action, changes,
            excluded, match_registry_id, match_user_id, result_registry_id, error_message
       FROM student_import_rows WHERE ${where.join(' AND ')}
      ORDER BY row_number LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    items: rows.map((r) => ({
      id: r.id, rowNumber: r.row_number, status: r.status, action: r.action, excluded: r.excluded,
      values: r.normalized, original: r.resolved?.original ?? {}, resolved: { ...r.resolved, original: undefined },
      overrides: r.overrides, issues: r.issues, changes: r.changes,
      matchRegistryId: r.match_registry_id, matchUserId: r.match_user_id, resultRegistryId: r.result_registry_id, error: r.error_message,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}

/** Step 6: correct values, exclude a row, or approve sensitive updates; then re-validate the session. */
export async function updateRow(actor, id, rowId, { overrides, excluded, approve }) {
  const session = await loadSession(id);
  assertEditable(session);
  const { rows } = await pool.query('SELECT id, overrides, changes, status FROM student_import_rows WHERE id = $1 AND session_id = $2', [rowId, id]);
  const row = rows[0];
  if (!row) throw ApiError.notFound('Row not found.', 'ROW_NOT_FOUND');
  if (['imported', 'updated'].includes(row.status)) throw ApiError.conflict('This row has already been imported.', 'ROW_IMPORTED');
  const nextOverrides = { ...row.overrides };
  for (const [field, value] of Object.entries(overrides ?? {})) {
    if (!FIELD_BY_KEY[field]) throw ApiError.validation('Unknown field.', { [field]: 'Unknown field' });
    if (value === undefined) delete nextOverrides[field];
    else nextOverrides[field] = value === null ? null : String(value).slice(0, 255);
  }
  const changes = { ...row.changes };
  for (const [field, ok] of Object.entries(approve ?? {})) {
    if (changes[field]) changes[field] = { ...changes[field], approved: Boolean(ok) };
  }
  await pool.query(
    'UPDATE student_import_rows SET overrides = $2, excluded = COALESCE($3, excluded), changes = $4 WHERE id = $1',
    [rowId, JSON.stringify(nextOverrides), excluded ?? null, JSON.stringify(changes)],
  );
  if (checkMapping(session.mapping).ok) await validateSession(id);
  return { session: await getSession(id), row: (await listRows(id, { rowId, page: 1, pageSize: 1 })).items[0] };
}

/** Undo every correction on a row. */
export async function resetRow(actor, id, rowId) {
  const session = await loadSession(id);
  assertEditable(session);
  await pool.query("UPDATE student_import_rows SET overrides = '{}', excluded = FALSE, changes = '{}' WHERE id = $1 AND session_id = $2 AND status NOT IN ('imported','updated')", [rowId, id]);
  if (checkMapping(session.mapping).ok) await validateSession(id);
  return getSession(id);
}

// ─── Confirmation and processing ────────────────────────────────────────────

let kicking = false;
function kick() {
  if (env.isTest || kicking) return;
  kicking = true;
  setImmediate(async () => {
    try {
      await processPendingImports();
    } catch (err) {
      logger.error('Student import run failed', err);
    } finally {
      kicking = false;
    }
  });
}

/**
 * Step 7: confirm. Idempotent: confirming a session that is already running or
 * finished returns its current state; an idempotency key that was already used
 * for another session is rejected.
 */
export async function confirmImport(actor, id, { importMode = 'strict', idempotencyKey }) {
  const outcome = await withTransaction(async (db) => {
    const session = await loadSession(id, db, { lock: true });
    if (['processing', 'completed', 'completed_with_errors'].includes(session.status)) return { already: true };
    assertEditable(session);
    if (session.status !== 'ready') throw ApiError.conflict('Validate the import before confirming it.', 'NOT_VALIDATED');
    const summary = session.summary ?? {};
    if (importMode === 'strict' && (summary.invalid || summary.duplicate || summary.conflict)) {
      throw ApiError.conflict('Strict import needs every row to be valid. Fix or exclude the rows with errors, or choose "valid rows only".', 'ROWS_INVALID');
    }
    if (!summary.readyToImport) throw ApiError.conflict('There are no rows to import.', 'NOTHING_TO_IMPORT');
    try {
      await db.query(
        `UPDATE student_import_sessions SET status = 'processing', import_mode = $2, idempotency_key = COALESCE($3, idempotency_key),
                confirmed_by = $4, confirmed_at = now(), locked_at = NULL, attempts = 0, error_message = NULL WHERE id = $1`,
        [id, importMode, idempotencyKey ?? null, actor.id],
      );
    } catch (err) {
      if (err.code === '23505') throw ApiError.conflict('This import was already submitted.', 'DUPLICATE_SUBMISSION');
      throw err;
    }
    await recordAdminAction(db, actor, { action: 'students.import_confirmed', entityType: 'student_import', entityId: id, entityLabel: session.file_name, next: { importMode, rows: summary.readyToImport } });
    return { already: false };
  });
  if (!outcome.already) kick();
  return getSession(id);
}

async function claimSession(db) {
  const { rows } = await db.query(
    `SELECT id FROM student_import_sessions
      WHERE status = 'processing' AND (locked_at IS NULL OR locked_at < now() - make_interval(mins => $1))
      ORDER BY confirmed_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    [STALE_MINUTES],
  );
  if (!rows[0]) return null;
  const { rows: claimed } = await db.query(
    "UPDATE student_import_sessions SET locked_at = now(), attempts = attempts + 1, started_at = COALESCE(started_at, now()) WHERE id = $1 RETURNING *",
    [rows[0].id],
  );
  return claimed[0];
}

/** Process confirmed imports (background worker; also run by the scheduler for crash recovery). */
export async function processPendingImports({ limit = 5 } = {}) {
  let processed = 0;
  for (; processed < limit; processed += 1) {
    const session = await withTransaction(claimSession);
    if (!session) break;
    if (session.attempts > MAX_ATTEMPTS) {
      await pool.query("UPDATE student_import_sessions SET status = 'failed', finished_at = now(), locked_at = NULL, error_message = $2 WHERE id = $1",
        [session.id, 'The import stopped repeatedly and was abandoned. No students were changed by the unfinished runs.']);
      continue;
    }
    try {
      await executeImport(session);
    } catch (err) {
      logger.error(`Student import ${session.id} failed`, { code: err.code, message: err.message });
      const userMessage = err instanceof ApiError ? err.message : 'The import failed and was rolled back. No students were changed.';
      await pool.query(
        "UPDATE student_import_sessions SET status = 'failed', finished_at = now(), locked_at = NULL, error_message = $2 WHERE id = $1 AND status = 'processing'",
        [session.id, userMessage],
      );
    }
  }
  return processed;
}

const EDITABLE_COLUMNS = {
  // field → [roster column, account table, account column]
  full_name: ['full_name', 'users', 'full_name'],
  email: ['email', 'users', 'email'],
  mobile: ['mobile', 'users', 'mobile'],
  alternate_mobile: ['alternate_mobile', 'students', 'alternate_mobile'],
  department: ['department', 'students', 'department'],
  academic_year: ['academic_year', 'students', 'academic_year'],
  course: ['course', 'students', 'course'],
  batch: ['batch', 'students', 'batch'],
  section: ['section', 'students', 'section'],
  admission_date: ['admission_date', 'students', 'admission_date'],
  expected_graduation: ['expected_graduation_date', 'students', 'expected_graduation_date'],
  bed_number: ['bed_number', 'students', 'bed_number'],
};

async function applyUpdate(db, actor, row) {
  const approved = Object.entries(row.changes ?? {}).filter(([, c]) => c.approved);
  if (!approved.length) return false;
  const roster = {};
  const users = {};
  const students = {};
  let room = null;
  for (const [field, c] of approved) {
    if (field === 'room') { room = Number(c.incoming); continue; }
    if (field === 'mentor') {
      const target = row.match_registry_id ? { registry_id: row.match_registry_id } : { student_id: row.match_user_id };
      await assignTarget(db, actor, 'mentor', Number(c.incoming), target, { transfer: false });
      continue;
    }
    const [rosterCol, table, col] = EDITABLE_COLUMNS[field];
    roster[rosterCol] = c.incoming;
    (table === 'users' ? users : students)[col] = c.incoming;
  }
  const set = (obj, start) => Object.keys(obj).map((k, i) => `${k} = $${i + start}`).join(', ');
  if (row.match_registry_id) {
    if (room && !row.match_user_id) roster.allocated_room_id = room;
    if (Object.keys(roster).length) {
      await db.query(`UPDATE student_registry SET ${set(roster, 3)}, updated_by = $2 WHERE id = $1`, [row.match_registry_id, actor.id, ...Object.values(roster)]);
    }
  }
  if (row.match_user_id) {
    if (Object.keys(users).length) await db.query(`UPDATE users SET ${set(users, 2)} WHERE id = $1`, [row.match_user_id, ...Object.values(users)]);
    if (Object.keys(students).length) await db.query(`UPDATE students SET ${set(students, 2)} WHERE user_id = $1`, [row.match_user_id, ...Object.values(students)]);
    if (room) {
      const current = await db.query('SELECT id, room_id FROM room_assignments WHERE student_id = $1 AND vacated_at IS NULL', [row.match_user_id]);
      if (current.rows[0]?.room_id !== room) {
        if (current.rows[0]) await db.query('UPDATE room_assignments SET vacated_at = now(), vacated_by = $2 WHERE id = $1', [current.rows[0].id, actor.id]);
        await db.query(
          `INSERT INTO room_assignments (student_id, room_id, source, assigned_by, notes) VALUES ($1, $2, $3, $4, 'Student import')`,
          [row.match_user_id, room, current.rows[0] ? 'transfer' : 'admin_assignment', actor.id],
        );
      }
    }
  }
  await recordAdminAction(db, actor, {
    action: 'student.import_updated', entityType: 'student', entityId: row.match_user_id ?? row.match_registry_id,
    entityLabel: row.normalized.register_number,
    previous: Object.fromEntries(approved.map(([f, c]) => [f, c.currentLabel ?? c.current])),
    next: Object.fromEntries(approved.map(([f, c]) => [f, c.incomingLabel ?? c.incoming])),
  });
  return true;
}

async function executeImport(claimed) {
  const actor = { id: claimed.confirmed_by, fullName: 'Student import', role: 'admin' };
  const { rows: who } = await pool.query('SELECT full_name FROM users WHERE id = $1', [claimed.confirmed_by]);
  actor.fullName = who[0]?.full_name ?? actor.fullName;

  await withTransaction(async (db) => {
    const session = await loadSession(claimed.id, db, { lock: true });
    if (session.status !== 'processing') return;
    // Lock every room the import touches, in id order, so concurrent imports/registrations can't overfill them.
    await db.query(
      `SELECT r.id FROM rooms r WHERE r.id IN (
         SELECT (resolved->>'roomId')::int FROM student_import_rows WHERE session_id = $1 AND resolved ? 'roomId')
       ORDER BY r.id FOR UPDATE`,
      [session.id],
    );
    // Re-validate against the data as it is now, inside the locked transaction.
    const { summary } = await runValidation(session, db);
    if (session.import_mode === 'strict' && (summary.invalid || summary.duplicate || summary.conflict)) {
      throw ApiError.conflict(`Records changed since validation: ${summary.invalid + summary.duplicate + summary.conflict} row(s) now have errors. Review them and confirm again.`, 'ROWS_INVALID');
    }
    const { rows } = await db.query('SELECT * FROM student_import_rows WHERE session_id = $1 ORDER BY row_number', [session.id]);
    const creates = rows.filter((r) => r.action === 'create' && ['ready', 'warning'].includes(r.status));
    const updates = rows.filter((r) => r.action === 'update' && r.status === 'update');

    let imported = 0;
    const failedIds = [];
    for (let i = 0; i < creates.length; i += 500) {
      const chunk = creates.slice(i, i + 500);
      const payload = chunk.map((r) => ({
        register_number: r.normalized.register_number, full_name: r.normalized.full_name, department: r.normalized.department,
        academic_year: r.normalized.academic_year, email: r.normalized.email, mobile: r.normalized.mobile ?? null,
        alternate_mobile: r.normalized.alternate_mobile ?? null, course: r.normalized.course ?? null, batch: r.normalized.batch ?? null, section: r.normalized.section ?? null,
        admission_date: r.normalized.admission_date ?? null, expected_graduation_date: r.normalized.expected_graduation ?? null,
        allocated_room_id: r.resolved.roomId ?? null, bed_number: r.normalized.bed_number ?? null,
      }));
      const { rows: inserted } = await db.query(
        `INSERT INTO student_registry (register_number, full_name, department, academic_year, email, mobile, alternate_mobile, course, batch, section,
                                       admission_date, expected_graduation_date, allocated_room_id, bed_number, source, import_session_id, created_by, updated_by)
         SELECT x.register_number, x.full_name, x.department, x.academic_year, x.email, x.mobile, x.alternate_mobile, x.course, x.batch, x.section,
                x.admission_date, x.expected_graduation_date, x.allocated_room_id, x.bed_number, 'excel', $2, $3, $3
           FROM jsonb_to_recordset($1::jsonb) AS x(register_number text, full_name text, department text, academic_year smallint, email text,
                mobile text, alternate_mobile text, course text, batch text, section text, admission_date date, expected_graduation_date date,
                allocated_room_id int, bed_number text)
         ON CONFLICT DO NOTHING
         RETURNING id, register_number`,
        [JSON.stringify(payload), session.id, actor.id],
      );
      const byReg = new Map(inserted.map((r) => [r.register_number, r.id]));
      for (const r of chunk) {
        if (byReg.has(r.normalized.register_number)) {
          r.result = byReg.get(r.normalized.register_number);
          imported += 1;
        } else failedIds.push(r.id);
      }
      // New students can't have an assignment yet. Naming the class mentor needs no individual one.
      const mentors = chunk.filter((r) => r.result && r.resolved.mentorId && r.resolved.mentorId !== r.resolved.classMentorId);
      if (mentors.length) {
        await db.query(
          'INSERT INTO mentor_assignments (mentor_id, registry_id, assigned_by) SELECT x.m, x.r, $3 FROM unnest($1::int[], $2::int[]) AS x(m, r)',
          [mentors.map((r) => r.resolved.mentorId), mentors.map((r) => r.result), actor.id],
        );
        await auditConfig(db, actor, 'mentor_assignment.imported', { entityType: 'student_import', entityId: session.id, entityLabel: session.file_name, next: { students: mentors.length } });
      }
    }
    if (failedIds.length && session.import_mode === 'strict') {
      throw ApiError.conflict(`${failedIds.length} student(s) were registered by someone else while importing. Nothing was imported; validate and confirm again.`, 'CONCURRENT_CHANGE');
    }
    let updated = 0;
    for (const r of updates) if (await applyUpdate(db, actor, r)) { r.updatedOk = true; updated += 1; }
    if (updates.some((r) => r.updatedOk && r.changes.mentor?.approved)) await transferPending(db, actor, LEVELS[0]);

    // Final row states.
    const finalRows = rows.map((r) => {
      if (r.result) return { id: r.id, status: 'imported', result: r.result, error: null };
      if (r.updatedOk) return { id: r.id, status: 'updated', result: r.match_registry_id, error: null };
      if (failedIds.includes(r.id)) return { id: r.id, status: 'failed', result: null, error: 'Already registered by another process during the import.' };
      if (['imported', 'updated'].includes(r.status)) return null;
      const reason = r.status === 'excluded' ? 'Excluded by administrator.'
        : r.status === 'existing' ? 'Existing student; no changes applied.'
          : r.status === 'update' ? 'No approved changes.'
            : BLOCKING_STATUSES.includes(r.status) ? `Not imported: ${(r.issues ?? []).filter((i) => i.severity === 'error').map((i) => i.message).join(' ')}` : 'Skipped.';
      return { id: r.id, status: 'skipped', result: null, error: reason };
    }).filter(Boolean);
    for (let i = 0; i < finalRows.length; i += 1000) {
      await db.query(
        `UPDATE student_import_rows t SET status = x.status, result_registry_id = x.result, error_message = x.error
           FROM jsonb_to_recordset($1::jsonb) AS x(id int, status text, result int, error text) WHERE t.id = x.id`,
        [JSON.stringify(finalRows.slice(i, i + 1000))],
      );
    }
    const { rows: totals } = await db.query(
      `SELECT count(*) FILTER (WHERE status = 'imported') AS imported, count(*) FILTER (WHERE status = 'updated') AS updated,
              count(*) FILTER (WHERE status = 'failed') AS failed, count(*) FILTER (WHERE status = 'skipped') AS skipped,
              count(*) FILTER (WHERE status = 'skipped' AND error_message LIKE 'Existing student%') AS existing,
              count(*) FILTER (WHERE status = 'skipped' AND error_message LIKE 'Not imported%') AS rejected
         FROM student_import_rows WHERE session_id = $1`,
      [session.id],
    );
    const t = totals[0];
    const withErrors = t.failed > 0 || t.rejected > 0;
    await db.query(
      `UPDATE student_import_sessions SET status = $2, imported_rows = $3, updated_rows = $4, failed_rows = $5, skipped_rows = $6,
              duplicate_rows = $7, finished_at = now(), locked_at = NULL, error_message = NULL,
              summary = summary || jsonb_build_object('lastRun', jsonb_build_object('imported', $8::int, 'updated', $9::int))
        WHERE id = $1`,
      [session.id, withErrors ? 'completed_with_errors' : 'completed', t.imported, t.updated, t.failed, t.skipped, Number(t.existing) + Number(summary.duplicate ?? 0), imported, updated],
    );
    await recordAdminAction(db, actor, {
      action: 'students.imported', entityType: 'student_import', entityId: session.id, entityLabel: session.file_name,
      next: { imported, updated, failed: Number(t.failed), skipped: Number(t.skipped), mode: session.import_mode },
    });
  });
  const after = await loadSession(claimed.id);
  if (FINAL.includes(after.status) && after.file_path) await purgeFile(after);
}

async function purgeFile(session) {
  if (!session.file_path) return;
  await removeFile(session.file_path);
  await pool.query('UPDATE student_import_sessions SET file_path = NULL WHERE id = $1', [session.id]);
}

export async function cancelImport(actor, id) {
  const session = await withTransaction(async (db) => {
    const s = await loadSession(id, db, { lock: true });
    if (s.status === 'processing') throw ApiError.conflict('This import is already running.', 'IMPORT_RUNNING');
    if (FINAL.includes(s.status)) throw ApiError.conflict('This import is already finished.', 'IMPORT_CLOSED');
    await db.query("UPDATE student_import_sessions SET status = 'cancelled', finished_at = now() WHERE id = $1", [id]);
    await recordAdminAction(db, actor, { action: 'students.import_cancelled', entityType: 'student_import', entityId: id, entityLabel: s.file_name });
    return s;
  });
  await purgeFile(session);
  return getSession(id);
}

/** Re-open a failed or partly imported session so the remaining eligible rows can be imported. */
export async function retryImport(actor, id) {
  const session = await loadSession(id);
  if (!['failed', 'completed_with_errors'].includes(session.status)) throw ApiError.conflict('Only failed or partly completed imports can be retried.', 'NOT_RETRYABLE');
  // Rows are kept in the database, so the uploaded file itself is not needed to retry.
  await pool.query(
    `UPDATE student_import_rows SET status = 'pending', error_message = NULL
      WHERE session_id = $1 AND status IN ('failed', 'skipped') AND NOT excluded`,
    [id],
  );
  await pool.query(
    `UPDATE student_import_sessions SET status = 'mapping_required', expires_at = GREATEST(expires_at, now() + interval '24 hours'),
            error_message = NULL WHERE id = $1`,
    [id],
  );
  await recordAdminAction(pool, actor, { action: 'students.import_retried', entityType: 'student_import', entityId: id, entityLabel: session.file_name });
  return validateSession(id);
}

/**
 * Compensating rollback: deactivate the roster entries this import created that
 * have not registered an account yet, and release their room reservations.
 * Students who already registered, and updates to existing students, are left
 * alone (reported back) and must be corrected individually.
 */
export async function rollbackImport(actor, id, { reason }) {
  return withTransaction(async (db) => {
    const session = await loadSession(id, db, { lock: true });
    if (!['completed', 'completed_with_errors'].includes(session.status)) throw ApiError.conflict('Only completed imports can be rolled back.', 'NOT_ROLLBACKABLE');
    const { rows } = await db.query(
      `UPDATE student_registry sr SET is_active = FALSE, allocated_room_id = NULL, deactivated_at = now(),
              deactivation_reason = left($3, 500), updated_by = $2
        WHERE sr.import_session_id = $1 AND sr.is_active
          AND NOT EXISTS (SELECT 1 FROM students s WHERE s.registry_id = sr.id OR s.register_number = sr.register_number)
        RETURNING sr.id`,
      [id, actor.id, `Import rolled back: ${reason}`],
    );
    await db.query('UPDATE mentor_assignments SET ended_at = now(), ended_by = $2 WHERE ended_at IS NULL AND registry_id = ANY($1::int[])', [rows.map((r) => r.id), actor.id]);
    const { rows: kept } = await db.query(
      `SELECT count(*) AS n FROM student_registry sr WHERE sr.import_session_id = $1
          AND EXISTS (SELECT 1 FROM students s WHERE s.registry_id = sr.id OR s.register_number = sr.register_number)`,
      [id],
    );
    const result = { deactivated: rows.length, alreadyRegistered: Number(kept[0].n), updatesNotReverted: session.updated_rows };
    await db.query("UPDATE student_import_sessions SET summary = summary || jsonb_build_object('rollback', $2::jsonb) WHERE id = $1",
      [id, JSON.stringify({ ...result, at: new Date().toISOString(), by: actor.fullName, reason })]);
    await recordAdminAction(db, actor, { action: 'students.import_rolled_back', entityType: 'student_import', entityId: id, entityLabel: session.file_name, next: { ...result, reason } });
    return result;
  });
}

// ─── Reports ────────────────────────────────────────────────────────────────

export async function errorReportRows(id) {
  await loadSession(id);
  const { rows } = await pool.query(
    "SELECT row_number, issues, status FROM student_import_rows WHERE session_id = $1 AND jsonb_array_length(issues) > 0 ORDER BY row_number",
    [id],
  );
  const out = [];
  for (const r of rows) {
    for (const i of r.issues) {
      if (i.severity === 'info') continue;
      out.push([r.row_number, i.column ?? '', i.field ? FIELD_BY_KEY[i.field]?.label ?? i.field : '', i.original ?? '', i.normalized ?? '', i.severity, i.code, i.message, i.suggestion ?? '', r.status]);
    }
  }
  return { headers: ['Excel row', 'Excel column', 'Field', 'Original value', 'Normalised value', 'Severity', 'Error type', 'Explanation', 'Suggested correction', 'Row status'], rows: out };
}

export async function summaryReportRows(id) {
  await loadSession(id);
  const { rows } = await pool.query(
    'SELECT row_number, normalized, resolved, status, action, error_message FROM student_import_rows WHERE session_id = $1 ORDER BY row_number',
    [id],
  );
  return {
    headers: ['Excel row', 'Register number', 'Name', 'Department', 'Room', 'Status', 'Action', 'Note'],
    rows: rows.map((r) => [r.row_number, r.normalized.register_number ?? '', r.normalized.full_name ?? '', r.normalized.department ?? '',
      r.resolved?.room ?? '', r.status, r.action ?? '', r.error_message ?? '']),
  };
}

// ─── Maintenance (scheduler) ────────────────────────────────────────────────

/** Expire abandoned sessions, release stale locks, purge old row data and files. */
export async function maintainImports() {
  const settings = await getImportSettings();
  const { rows: expired } = await pool.query(
    `UPDATE student_import_sessions SET status = 'expired', finished_at = now()
      WHERE expires_at < now() AND status IN ('uploaded', 'mapping_required', 'validating', 'ready') RETURNING id, file_path`,
  );
  const { rows: done } = await pool.query(
    `SELECT id, file_path FROM student_import_sessions WHERE file_path IS NOT NULL AND status IN ('completed','completed_with_errors','failed','cancelled','expired')`,
  );
  for (const s of [...expired, ...done]) if (s.file_path) await purgeFile(s);
  const { rowCount: purgedRows } = await pool.query(
    `DELETE FROM student_import_rows WHERE session_id IN (
       SELECT id FROM student_import_sessions WHERE finished_at < now() - make_interval(days => $1)
          AND status IN ('completed','completed_with_errors','failed','cancelled','expired'))`,
    [settings.retentionDays],
  );
  const processed = await processPendingImports();
  return { expired: expired.length, purgedRows, processed };
}
