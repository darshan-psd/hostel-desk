import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { testOutbox } from '../src/integrations/email/index.js';
import { applyManualMapping, autoMap, checkMapping, normaliseHeader } from '../src/modules/student-import/import.mapping.js';
import {
  normaliseAcademicYear, normaliseDate, normaliseEmail, normaliseGraduation, normaliseIdentifier, normaliseName, normalisePhone, normaliseRoom, inspect,
} from '../src/modules/student-import/import.normalize.js';
import { detectFileType } from '../src/modules/student-import/import.parse.js';
import { maintainImports, processPendingImports } from '../src/modules/student-import/import.service.js';
import { resolveDepartment } from '../src/modules/student-import/import.validate.js';
import { bearer, hostelQrToken, loginAs } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
const api = {
  get: (token, url) => request(app).get(url).set(bearer(token)),
  post: (token, url, body = {}) => request(app).post(url).set(bearer(token)).send(body),
  patch: (token, url, body = {}) => request(app).patch(url).set(bearer(token)).send(body),
};
const s = (v) => ({ t: 's', v });
const n = (v, w) => ({ t: 'n', v, ...(w ? { w } : {}) });

function workbook(rows, { sheet = 'Students', type = 'xlsx', extraSheets = [] } = {}) {
  const wb = XLSX.utils.book_new();
  for (const [name, data] of extraSheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), name);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return XLSX.write(wb, { type: 'buffer', bookType: type });
}
const HEADER = ['Student Name', 'Roll No', 'Mail ID', 'Mobile', 'Dept', 'Year', 'Hostel Name', 'Block', 'Room No'];
const student = (i, overrides = {}) => {
  const base = { name: `Import Student ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26) % 26)}`, reg: `26IMP${String(i).padStart(4, '0')}`,
    email: `import${i}@dsu.test`, phone: `9${String(800000000 + i)}`, dept: 'CSE', year: '1st Year', hostel: 'ABH', block: 'B', room: '201' };
  const v = { ...base, ...overrides };
  return [v.name, v.reg, v.email, v.phone, v.dept, v.year, v.hostel, v.block, v.room];
};

let admin;
let warden;
const upload = (buffer, name = 'students.xlsx', token = admin) => request(app).post('/api/admin/student-imports').set(bearer(token)).attach('file', buffer, name);
async function importAll(buffer, { name, mode, importMode = 'strict', mapping } = {}) {
  const up = await upload(buffer, name);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const id = up.body.data.id;
  const mapped = await api.post(admin, `/api/admin/student-imports/${id}/mapping`, { choices: mapping ?? [], duplicateMode: mode });
  assert.equal(mapped.status, 200, JSON.stringify(mapped.body));
  return { id, session: mapped.body.data };
}
async function confirm(id, importMode = 'strict', key) {
  const res = await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode, confirm: true, ...(key ? { idempotencyKey: key } : {}) });
  if (res.status === 202) await processPendingImports();
  return res;
}
const rowsOf = async (id, status) => (await api.get(admin, `/api/admin/student-imports/${id}/rows?pageSize=100${status ? `&status=${status}` : ''}`)).body.data;

before(async () => {
  await resetTestDatabase();
  admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post(admin, '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Imports@2026' });
  admin = await loginAs(app, 'admin1@example.com', 'Imports@2026');
  warden = await loginAs(app, 'WRD-ABH');
});
after(closePool);

describe('Column mapping engine', () => {
  const map = (headers, samples = {}) => autoMap(headers.map((header, index) => ({ index, header, samples: samples[index] ?? [] })));
  it('maps standard and alternative headers regardless of order, case and spacing', () => {
    const m = map(['  ROOM   no. ', 'mail_id', 'Full-Name', 'RollNo', 'contact no', 'DEPARTMENT NAME', 'current year', 'hostel code', 'Block Number']);
    assert.deepEqual(m.map((x) => x.field), ['room_number', 'email', 'full_name', 'register_number', 'mobile', 'department', 'academic_year', 'hostel', 'block']);
    assert.ok(m.every((x) => x.status === 'mapped' && x.confirmed));
    assert.equal(normaliseHeader(' Phone__Number '), 'phone no');
    assert.ok(checkMapping(m).ok);
  });
  it('flags duplicate headers, conflicting mappings, missing required and unknown columns', () => {
    const m = map(['Name', 'Name', 'Roll No', 'Register Number', 'Email', 'Favourite colour']);
    assert.equal(m[0].status, 'conflict');
    assert.equal(m[2].status, 'conflict', 'Roll No and Register Number both map to the register number');
    const check = checkMapping(m, new Set([5]));
    assert.ok(!check.ok);
    assert.ok(check.errors.some((e) => e.code === 'required_unmapped' && e.field === 'mobile'));
    assert.ok(check.warnings.some((w) => w.code === 'unmapped_column' && /Favourite colour/.test(w.message)));
    const fixed = applyManualMapping(m, [{ index: 1, ignore: true }, { index: 3, ignore: true }]);
    assert.equal(fixed[0].status, 'mapped');
    assert.equal(fixed[2].status, 'mapped');
  });
  it('only suggests fuzzy matches and never finalises them', () => {
    const m = map(['Studnt Name', 'Emial Adress']);
    assert.equal(m[0].status, 'suggested');
    assert.equal(m[0].confirmed, false);
    assert.ok(checkMapping(m).errors.some((e) => e.code === 'unconfirmed_suggestion'));
  });
  it('refuses mappings whose values contradict the header', () => {
    const m = map(['Mobile', 'Email', 'Roll No'], { 0: ['a@b.com', 'c@d.com'], 1: ['9876543210', '9876543211'], 2: ['9876543210', '9123456789'] });
    assert.ok(m.every((x) => x.status === 'suggested'), 'email data is never mapped into phone fields (and vice versa)');
  });
  it('treats roll number as register number only when configured', () => {
    assert.equal(autoMap([{ index: 0, header: 'Roll No' }], { rollNumberIsRegisterNumber: false })[0].field, null);
  });
});

describe('Value normalisation', () => {
  it('emails', () => {
    assert.equal(normaliseEmail(s('  Asha.R@DSU.Edu.IN ')).value, 'asha.r@dsu.edu.in');
    for (const bad of ['asha@', 'a b@x.com', 'a@x', 'a@x.com; b@y.com']) assert.equal(normaliseEmail(s(bad)).value, null, bad);
  });
  it('Indian phone formats, international numbers and invalid lengths', () => {
    for (const ok of ['9876543210', '+919876543210', '+91 98765 43210', '09876543210', '919876543210']) assert.equal(normalisePhone(s(ok)).value, '9876543210', ok);
    assert.equal(normalisePhone(n(9876543210)).value, '9876543210');
    assert.equal(normalisePhone(s('+44 7911 123456')).value, '+447911123456');
    for (const bad of ['98765', '987654321012', '5876543210', 'abc9876543210']) assert.equal(normalisePhone(s(bad)).value, null, bad);
  });
  it('identifiers keep leading zeros and refuse lost precision', () => {
    assert.equal(normaliseIdentifier(s(' 0012cse ')).value, '0012CSE');
    assert.equal(normaliseIdentifier(n(12, '0012')).value, '0012');
    assert.equal(normaliseIdentifier(n(1.23e17, '1.23E+17')).issues[0].code, 'precision_loss');
    assert.equal(normaliseIdentifier(s('21 ITE 1007')).value, null);
    assert.equal(normaliseRoom(s('001')).value, '001');
    assert.equal(normaliseRoom(s('a-101')).value, 'A-101');
    assert.equal(normaliseRoom(s('Room B203')).value, 'B203');
  });
  it('names keep Unicode and initials; empty, zero, false and placeholders are distinguished', () => {
    assert.equal(normaliseName(s('  R.  Priyā   Lakshmi ')).value, 'R. Priyā Lakshmi');
    assert.equal(normaliseName(s('தமிழ் செல்வி')).value, 'தமிழ் செல்வி');
    assert.equal(normaliseName(s('   ')).value, null);
    assert.equal(inspect(n(0)).empty, false);
    assert.equal(inspect({ t: 'b', v: false }).empty, false);
    assert.equal(inspect(s('N/A')).placeholder, true);
    assert.equal(inspect({ t: 'n', v: 3, f: 'A1+2' }).blocking.code, 'formula');
    assert.equal(normaliseName(s('=HYPERLINK("x")')).issues[0].code, 'suspicious_value');
  });
  it('academic years and dates', () => {
    for (const [v, want] of [['1', 1], ['First Year', 1], ['2nd Year', 2], ['Year 3', 3], ['IV Year', 4], [n(2), 2]]) {
      assert.equal(normaliseAcademicYear(typeof v === 'string' ? s(v) : v).value, want, String(v.v ?? v));
    }
    assert.equal(normaliseAcademicYear(s('7')).value, null);
    assert.equal(normaliseDate(s('2026-06-15')).value, '2026-06-15');
    assert.equal(normaliseDate(s('15/06/2026')).value, '2026-06-15');
    assert.equal(normaliseDate(s('03/04/2026')).issues[0].code, 'ambiguous_date');
    assert.equal(normaliseDate(s('31/02/2026')).value, null);
    assert.equal(normaliseDate(s('12 Jun 2026')).value, '2026-06-12');
    assert.equal(normaliseGraduation(s('2029')).value, '2029-05-31');
  });
  it('department aliases must resolve to exactly one department', () => {
    const depts = [{ id: 1, name: 'Information Technology', code: 'IT', aliases: [], is_active: true }, { id: 2, name: 'Artificial Intelligence and Data Science', code: 'AIDS', aliases: ['AI & DS', 'IT'], is_active: true }];
    assert.equal(resolveDepartment('AI and DS', depts).department.id, 2);
    assert.equal(resolveDepartment('it', depts).error.code, 'ambiguous_department');
    assert.equal(resolveDepartment('Robotics', depts).error.code, 'unknown_department');
  });
});

describe('File intake', () => {
  it('rejects unsupported, mismatched, corrupted and macro files; accepts xlsx, xls and csv', async () => {
    const xlsx = workbook([HEADER, student(1)]);
    assert.equal(detectFileType(xlsx, 'a.xlsx'), 'xlsx');
    assert.equal(detectFileType(workbook([HEADER, student(1)], { type: 'biff8' }), 'a.xls'), 'xls');
    assert.equal(detectFileType(Buffer.from('a,b\n1,2\n'), 'a.csv'), 'csv');
    assert.throws(() => detectFileType(xlsx, 'a.xlsm'), /Macro/);
    assert.throws(() => detectFileType(xlsx, 'a.csv'), /does not match|not a valid/);
    assert.throws(() => detectFileType(Buffer.from('PK\u0003\u0004garbage'), 'a.xlsx'), /damaged/);
    assert.throws(() => detectFileType(Buffer.from([0xff, 0xfe, 0x00, 0x41]), 'a.csv'), /not a text CSV|UTF-8/);
    const res = await upload(Buffer.from('not a workbook'), 'evil.exe');
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'UNSUPPORTED_FILE');
  });
  it('only administrators can import; wardens and anonymous users are refused', async () => {
    assert.equal((await upload(workbook([HEADER, student(1)]), 'x.xlsx', warden)).status, 403);
    assert.equal((await request(app).get('/api/admin/student-imports')).status, 401);
  });
  it('the template downloads with reference sheets and text-formatted identifier columns', async () => {
    const res = await api.get(admin, '/api/admin/student-imports/template').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(res.status, 200);
    const wb = XLSX.read(res.body, { type: 'buffer', cellNF: true });
    assert.deepEqual(wb.SheetNames, ['Students', 'Instructions', 'Hostels', 'Blocks', 'Rooms', 'Departments', 'Faculty', 'Academic Years']);
    assert.equal(wb.Sheets.Students.B2.v, '26CSE0001');
    assert.equal(wb.Sheets.Students.B2.t, 's');
    assert.ok(XLSX.utils.sheet_to_json(wb.Sheets.Rooms).some((r) => r['Hostel code'] === 'NGH' && r['Room number'] === '101'));
    // The sample rows are refused if imported unchanged.
    const { id } = await importAll(res.body, { name: 'template.xlsx' });
    const rows = await rowsOf(id);
    assert.ok(rows.every((r) => r.issues.some((i) => i.code === 'sample_row')));
  });
});

describe('Import workflow', () => {
  let firstId;
  it('uploads, maps automatically, validates and previews without writing students', async () => {
    const before = (await pool.query('SELECT count(*) FROM student_registry')).rows[0].count;
    const file = workbook([HEADER, student(1), student(2, { room: '202', phone: '+91 98000 00002' }), student(3, { hostel: 'NGH', block: 'A', room: '101', dept: 'Information Technology' })]);
    const up = await upload(file);
    assert.equal(up.status, 201);
    assert.equal(up.body.data.status, 'mapping_required');
    assert.ok(up.body.data.mappingCheck.ok);
    assert.deepEqual(up.body.data.mapping.map((m) => m.field), ['full_name', 'register_number', 'email', 'mobile', 'department', 'academic_year', 'hostel', 'block', 'room_number']);
    firstId = up.body.data.id;
    const mapped = await api.post(admin, `/api/admin/student-imports/${firstId}/mapping`, {});
    assert.equal(mapped.body.data.status, 'ready');
    assert.equal(mapped.body.data.summary.readyToImport, 3);
    const rows = await rowsOf(firstId);
    assert.equal(rows[0].values.department, 'Computer Science and Engineering', 'CSE resolves to the department');
    assert.equal(rows[0].values.academic_year, 1);
    assert.equal(rows[1].values.mobile, '9800000002');
    assert.equal(rows[2].resolved.room, 'NGH · Block A · Room 101');
    assert.equal((await pool.query('SELECT count(*) FROM student_registry')).rows[0].count, before, 'nothing saved during preview');
  });
  it('imports in one transaction with source Excel and the batch recorded; a second confirm is idempotent', async () => {
    const res = await confirm(firstId, 'strict', 'first-import-key');
    assert.equal(res.status, 202);
    const again = await api.post(admin, `/api/admin/student-imports/${firstId}/confirm`, { importMode: 'strict', confirm: true, idempotencyKey: 'first-import-key' });
    assert.equal(again.status, 202);
    const session = (await api.get(admin, `/api/admin/student-imports/${firstId}`)).body.data;
    assert.equal(session.status, 'completed');
    assert.equal(session.counts.imported, 3);
    assert.equal(session.fileAvailable, false, 'the uploaded file is deleted once the import finishes');
    const { rows } = await pool.query(`SELECT register_number, source, import_session_id, allocated_room_id, mobile, created_by FROM student_registry WHERE register_number LIKE '26IMP%' ORDER BY register_number`);
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r) => r.source === 'excel' && r.import_session_id === firstId && r.allocated_room_id && r.created_by));
    const ngh = await pool.query(`SELECT h.code FROM student_registry sr JOIN rooms r ON r.id = sr.allocated_room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id WHERE sr.register_number = '26IMP0003'`);
    assert.equal(ngh.rows[0].code, 'NGH', 'room 101 resolved inside NGH, not ABH');
    const audit = await pool.query(`SELECT 1 FROM admin_audit_logs WHERE action = 'students.imported' AND entity_id = $1`, [firstId]);
    assert.equal(audit.rowCount, 1);
  });
  it('re-importing the same spreadsheet creates no duplicates', async () => {
    const file = workbook([HEADER, student(1), student(2, { room: '202', phone: '+91 98000 00002' }), student(3, { hostel: 'NGH', block: 'A', room: '101', dept: 'Information Technology' })]);
    const { id, session } = await importAll(file);
    assert.equal(session.summary.existing, 3);
    assert.equal(session.summary.readyToImport, 0);
    const res = await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode: 'strict', confirm: true });
    assert.equal(res.body.error.code, 'NOTHING_TO_IMPORT');
    assert.equal((await pool.query(`SELECT count(*) FROM student_registry WHERE register_number LIKE '26IMP%'`)).rows[0].count, 3);
  });
  it('detects duplicates in the file, identity conflicts and existing accounts', async () => {
    const file = workbook([HEADER,
      student(10), student(10, { email: 'other10@dsu.test' }), // repeated roll number
      student(11, { email: 'import1@dsu.test' }), // email belongs to 26IMP0001
      student(12, { reg: '22CSE1001', email: 'import2@dsu.test' }), // registered demo student + another student's email
      student(13, { email: 'admin1@example.com' }), // email of an admin account
    ]);
    const { id } = await importAll(file);
    const rows = await rowsOf(id);
    assert.equal(rows[0].status, 'ready');
    assert.equal(rows[1].status, 'duplicate');
    assert.equal(rows[2].status, 'conflict');
    assert.equal(rows[3].status, 'conflict', 'roll number matches one student but the email another person');
    assert.equal(rows[4].status, 'conflict');
    const strict = await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode: 'strict', confirm: true });
    assert.equal(strict.body.error.code, 'ROWS_INVALID');
    // Explicit partial import: only valid rows; every excluded row keeps its reason.
    assert.equal((await confirm(id, 'valid_only')).status, 202);
    const session = (await api.get(admin, `/api/admin/student-imports/${id}`)).body.data;
    assert.equal(session.status, 'completed_with_errors');
    assert.equal(session.counts.imported, 1);
    const after = await rowsOf(id);
    assert.ok(after.filter((r) => r.status === 'skipped').every((r) => r.error.startsWith('Not imported')));
    const errors = await api.get(admin, `/api/admin/student-imports/${id}/errors`);
    assert.match(errors.text, /Excel row,Excel column,Field,Original value/);
    assert.match(errors.text, /Same register number as row 2/);
  });
  it('validates relationships: unknown block, room in another block, department, capacity', async () => {
    const file = workbook([HEADER,
      student(20, { block: 'Z' }),
      student(21, { hostel: 'NGH', block: 'B', room: '101' }), // NGH has no block B
      student(22, { dept: 'Robotics' }),
      student(23, { room: '999' }),
      student(24, { room: '203' }), student(25, { room: '203' }), student(26, { room: '203' }), student(27, { room: '203' }), // capacity 3
      student(28, { hostel: '', block: '', room: '' }),
    ]);
    const { id } = await importAll(file);
    const rows = await rowsOf(id);
    const code = (r) => r.issues.filter((i) => i.severity === 'error').map((i) => i.code);
    assert.deepEqual(code(rows[0]), ['unknown_block']);
    assert.deepEqual(code(rows[1]), ['unknown_block']);
    assert.deepEqual(code(rows[2]), ['unknown_department']);
    assert.deepEqual(code(rows[3]), ['unknown_room']);
    assert.deepEqual(rows.slice(4, 8).map((r) => r.status), ['ready', 'ready', 'ready', 'invalid']);
    assert.deepEqual(code(rows[7]), ['room_full']);
    assert.equal(rows[8].status, 'warning', 'no room is allowed with a warning');
    const issue = rows[3].issues.find((i) => i.code === 'unknown_room');
    assert.equal(issue.column, 'Room No');
    assert.equal(issue.original, '999');
    assert.match(issue.message, /Room 999 does not exist in ABH · Block B/);
  });
  it('lets administrators correct, exclude and revalidate rows before importing', async () => {
    const noRoom = { hostel: '', block: '', room: '' };
    const file = workbook([HEADER, student(30, { ...noRoom, email: 'bad-email' }), student(31, { ...noRoom, dept: 'Robotics' }), student(32, noRoom)]);
    const { id } = await importAll(file);
    let rows = await rowsOf(id);
    let res = await api.patch(admin, `/api/admin/student-imports/${id}/rows/${rows[0].id}`, { overrides: { email: 'import30@dsu.test' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.row.status, 'warning', 'email fixed; only the "no room" warning remains');
    res = await api.patch(admin, `/api/admin/student-imports/${id}/rows/${rows[1].id}`, { excluded: true });
    assert.equal(res.body.data.row.status, 'excluded');
    rows = await rowsOf(id);
    assert.equal(rows[0].original.email, 'bad-email', 'the original value is kept beside the correction');
    const confirmed = await confirm(id);
    assert.equal(confirmed.status, 202, JSON.stringify(confirmed.body));
    const session = (await api.get(admin, `/api/admin/student-imports/${id}`)).body.data;
    assert.equal(session.counts.imported, 2);
    assert.equal(session.status, 'completed');
  });
  it('update mode previews changes, never blanks fields, and needs approval for name, email and room', async () => {
    const file = workbook([['Student Name', 'Roll No', 'Mail ID', 'Mobile', 'Dept', 'Year', 'Batch', 'Hostel Name', 'Block', 'Room No'],
      ['Import Student BA renamed', '26IMP0001', 'import1@dsu.test', '9800000001', 'CSE', '2', '2026-2030', 'ABH', 'B', '204']]);
    const { id } = await importAll(file, { mode: 'update' });
    let [row] = await rowsOf(id);
    assert.equal(row.status, 'update');
    assert.equal(row.changes.academic_year.incoming, 2);
    assert.equal(row.changes.full_name.approved, false);
    assert.equal(row.changes.room.incomingLabel, 'ABH · Block B · Room 204');
    const res = await api.patch(admin, `/api/admin/student-imports/${id}/rows/${row.id}`, { approve: { room: true } });
    [row] = [res.body.data.row];
    assert.equal(row.changes.room.approved, true);
    assert.equal((await confirm(id)).status, 202);
    const { rows } = await pool.query(`SELECT full_name, academic_year, batch, mobile, r.room_number FROM student_registry sr JOIN rooms r ON r.id = sr.allocated_room_id WHERE register_number = '26IMP0001'`);
    assert.equal(rows[0].academic_year, 2);
    assert.equal(rows[0].batch, '2026-2030');
    assert.equal(rows[0].room_number, '204');
    assert.notEqual(rows[0].full_name, 'Import Student BA renamed', 'unapproved name change is not applied');
  });
  it('strict new-students-only mode rejects existing students', async () => {
    const { id, session } = await importAll(workbook([HEADER, student(1)]), { mode: 'strict_new' });
    assert.equal(session.summary.duplicate, 1);
    assert.equal((await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode: 'strict', confirm: true })).body.error.code, 'ROWS_INVALID');
  });
  it('rolls back the whole strict import when data changes during processing', async () => {
    const { id } = await importAll(workbook([HEADER, student(40), student(41)]));
    assert.equal((await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode: 'strict', confirm: true })).status, 202);
    // Someone else adds a student with row 41's email between confirmation and processing.
    await pool.query(`INSERT INTO student_registry (register_number, full_name, department, academic_year, email) VALUES ('26RACE041', 'Race Condition', 'Civil Engineering', 1, 'import41@dsu.test')`);
    await processPendingImports();
    const session = (await api.get(admin, `/api/admin/student-imports/${id}`)).body.data;
    assert.equal(session.status, 'failed');
    assert.match(session.errorMessage, /changed since validation/);
    assert.equal((await pool.query(`SELECT count(*) FROM student_registry WHERE register_number = '26IMP0040'`)).rows[0].count, 0, 'nothing was imported');
    // Retry revalidates; the remaining eligible row can then be imported.
    const retried = await api.post(admin, `/api/admin/student-imports/${id}/retry`);
    assert.equal(retried.body.data.summary.readyToImport, 1);
    assert.equal((await confirm(id, 'valid_only')).status, 202);
    assert.equal((await pool.query(`SELECT count(*) FROM student_registry WHERE register_number = '26IMP0040'`)).rows[0].count, 1);
  });
  it('recovers an import interrupted by a restart', async () => {
    const { id } = await importAll(workbook([HEADER, student(50)]));
    await pool.query(`UPDATE student_import_sessions SET status = 'processing', confirmed_by = (SELECT id FROM users WHERE email = 'admin1@example.com'),
                         confirmed_at = now(), locked_at = now() - interval '1 hour', attempts = 1 WHERE id = $1`, [id]);
    await maintainImports();
    assert.equal((await api.get(admin, `/api/admin/student-imports/${id}`)).body.data.status, 'completed');
  });
  it('cancels an import and expires abandoned sessions', async () => {
    const { id } = await importAll(workbook([HEADER, student(60)]));
    assert.equal((await api.post(admin, `/api/admin/student-imports/${id}/cancel`)).body.data.status, 'cancelled');
    assert.equal((await api.post(admin, `/api/admin/student-imports/${id}/confirm`, { importMode: 'strict', confirm: true })).status, 409);
    const other = (await upload(workbook([HEADER, student(61)]))).body.data.id;
    await pool.query("UPDATE student_import_sessions SET expires_at = now() - interval '1 minute' WHERE id = $1", [other]);
    await maintainImports();
    const expired = (await api.get(admin, `/api/admin/student-imports/${other}`)).body.data;
    assert.equal(expired.status, 'expired');
    assert.equal(expired.fileAvailable, false);
  });
  it('csv and other worksheets: leading zeros survive and the right sheet can be chosen', async () => {
    const csv = Buffer.from(`${HEADER.join(',')}\nCsv Student,0026CSV01,csv1@dsu.test,09876500101,CSE,1,ABH,A,G01\n`);
    const up = await upload(csv, 'students.csv');
    assert.equal(up.status, 201);
    await api.post(admin, `/api/admin/student-imports/${up.body.data.id}/mapping`, {});
    const [row] = await rowsOf(up.body.data.id);
    assert.equal(row.values.register_number, '0026CSV01');
    assert.equal(row.values.room_number, 'G01');
    const multi = await upload(workbook([HEADER, student(70)], { sheet: 'Second', extraSheets: [['Notes', [['just notes']]]] }));
    assert.equal(multi.body.data.sheetName, 'Second', 'the first sheet with student data is chosen');
    const switched = await api.post(admin, `/api/admin/student-imports/${multi.body.data.id}/sheet`, { sheetName: 'Notes' });
    assert.equal(switched.status, 422);
  });
  it('compensating rollback deactivates unregistered students of an import', async () => {
    const res = await api.post(admin, `/api/admin/student-imports/${firstId}/rollback`, { reason: 'Wrong batch uploaded', confirm: true });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.deactivated, 3);
    const { rows } = await pool.query(`SELECT is_active, allocated_room_id FROM student_registry WHERE import_session_id = $1`, [firstId]);
    assert.ok(rows.every((r) => !r.is_active && r.allocated_room_id === null));
    assert.equal((await pool.query(`SELECT count(*) FROM student_registry WHERE import_session_id = $1`, [firstId])).rows[0].count, 3, 'records are kept, not deleted');
  });
  it('imports 5,000 rows within the configured limits', async () => {
    const rows = [HEADER];
    for (let i = 0; i < 5000; i += 1) rows.push(student(1000 + i, { hostel: '', block: '', room: '' }));
    const started = Date.now();
    const { id, session } = await importAll(workbook(rows));
    assert.equal(session.summary.readyToImport, 5000);
    assert.equal((await confirm(id)).status, 202);
    const done = (await api.get(admin, `/api/admin/student-imports/${id}`)).body.data;
    assert.equal(done.counts.imported, 5000);
    const seconds = (Date.now() - started) / 1000;
    assert.ok(seconds < 60, `took ${seconds}s`);
    console.log(`      5,000-row import: ${seconds.toFixed(1)} s end to end`);
  });
});

describe('Student records and QR registration', () => {
  let rosterId;
  it('adds a student manually with validation, duplicate checks and a room reservation', async () => {
    const body = { fullName: 'Manual Student', registerNumber: '26man0001', email: 'Manual1@DSU.test', mobile: '+91 90000 00001', department: 'IT', academicYear: 'First Year', roomId: null };
    const bad = await api.post(admin, '/api/admin/students', { ...body, email: 'nope', mobile: '123' });
    assert.equal(bad.status, 422);
    assert.ok(bad.body.error.details.fields.email && bad.body.error.details.fields.mobile);
    const room = (await pool.query(`SELECT r.id FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id WHERE h.code = 'ABH' AND b.code = 'A' AND r.room_number = '104'`)).rows[0].id;
    const created = await api.post(admin, '/api/admin/students', { ...body, roomId: room });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    rosterId = created.body.data.id;
    assert.equal(created.body.data.registerNumber, '26MAN0001');
    assert.equal(created.body.data.email, 'manual1@dsu.test');
    assert.equal(created.body.data.department, 'Information Technology');
    assert.equal(created.body.data.source, 'manual');
    assert.equal(created.body.data.accountStatus, 'awaiting_registration');
    const dup = await api.post(admin, '/api/admin/students', { ...body, email: 'manual2@dsu.test' });
    assert.equal(dup.status, 409);
    assert.equal((await api.post(warden, '/api/admin/students', body)).status, 403);
  });
  it('lists accounts and roster entries in one directory with summary cards, filters and scope', async () => {
    const all = await api.get(admin, '/api/admin/students?registration=all&search=26MAN0001');
    assert.equal(all.body.data.length, 1);
    assert.equal(all.body.data[0].kind, 'roster');
    const registeredOnly = await api.get(admin, '/api/admin/students?search=26MAN0001');
    assert.equal(registeredOnly.body.data.length, 0, 'the default list stays accounts-only for existing callers');
    const excel = await api.get(admin, '/api/admin/students?registration=all&source=excel&pageSize=5&sort=register&order=desc');
    assert.ok(excel.body.meta.total > 5000);
    const summary = (await api.get(admin, '/api/admin/students/summary')).body.data;
    assert.ok(summary.excel > 5000 && summary.manual >= 1 && summary.qr >= 1 && summary.awaiting > 0);
    const scoped = await api.get(warden, '/api/manage/students?registration=all&search=26IMP0003');
    assert.equal(scoped.body.data.length, 0, 'an ABH warden does not see an NGH student');
  });
  it('exports student reports as CSV, Excel and PDF with formula protection', async () => {
    await api.patch(admin, `/api/admin/students/roster/${rosterId}`, { course: '=cmd|calc' }).expect(422);
    const csv = await api.get(admin, '/api/admin/students/export?format=csv&registration=all&source=manual');
    assert.equal(csv.status, 200);
    assert.match(csv.text, /26MAN0001/);
    for (const [format, report] of [['xlsx', 'occupancy'], ['pdf', 'department_summary'], ['pdf', 'room_allocation'], ['xlsx', 'imports']]) {
      const res = await api.get(admin, `/api/admin/students/export?format=${format}&report=${report}`).buffer(true).parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      assert.equal(res.status, 200, `${format} ${report}`);
      assert.ok(res.body.length > 500);
    }
    assert.equal((await api.get(warden, '/api/admin/students/export')).status, 403);
  });
  it('an imported/manual student registers through the QR flow into the allocated room only', async () => {
    const token = await hostelQrToken('ABH');
    const details = { fullName: 'Manual Student', registerNumber: '26MAN0001', department: 'Information Technology', academicYear: 1, email: 'manual1@dsu.test', mobile: '9000000001' };
    const wrong = await request(app).post('/api/registration/start').send({ ...details, hostelQrToken: token, blockCode: 'A', roomNumber: '103' });
    assert.equal(wrong.status, 409);
    assert.equal(wrong.body.error.code, 'ROOM_NOT_ALLOCATED');
    const started = await request(app).post('/api/registration/start').send({ ...details, hostelQrToken: token, blockCode: 'A', roomNumber: '104' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const code = testOutbox.at(-1).text.match(/\b(\d{6})\b/)[1];
    const done = await request(app).post('/api/registration/complete').send({ verificationId: started.body.data.verificationId, code, password: 'Hostel@2026' });
    assert.equal(done.status, 201);
    assert.equal(done.body.data.user.student.room.roomNumber, '104');
    const list = await api.get(admin, '/api/admin/students?registration=all&search=26MAN0001');
    assert.equal(list.body.data.length, 1, 'no duplicate: the roster entry became the account');
    assert.equal(list.body.data[0].kind, 'account');
    assert.equal(list.body.data[0].source, 'manual');
    const again = await request(app).post('/api/registration/start').send({ ...details, hostelQrToken: token, blockCode: 'A', roomNumber: '104' });
    assert.equal(again.body.error.code, 'ALREADY_REGISTERED');
    const detail = await api.get(admin, `/api/admin/students/${done.body.data.user.id}`);
    assert.deepEqual(detail.body.data.complaintStats, { total: 0, pending: 0, resolved: 0, reopened: 0 });
  });
  it('reserved beds are not offered to other students and count against capacity', async () => {
    const roomId = (await pool.query(`SELECT r.id FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id WHERE h.code = 'NGH' AND r.room_number = '102'`)).rows[0].id;
    for (const i of [1, 2]) {
      const res = await api.post(admin, '/api/admin/students', { fullName: `Reserve Student ${'AB'[i - 1]}`, registerNumber: `26RES000${i}`, email: `reserve${i}@dsu.test`, mobile: `900000010${i}`, department: 'CSE', academicYear: 1, roomId });
      assert.equal(res.status, 201, JSON.stringify(res.body));
    }
    const third = await api.post(admin, '/api/admin/students', { fullName: 'Reserve Student C', registerNumber: '26RES0003', email: 'reserve3@dsu.test', mobile: '9000000103', department: 'CSE', academicYear: 1, roomId });
    assert.equal(third.body.error.code, 'ROOM_FULL');
    const options = await api.get(admin, `/api/admin/students/room-options?blockId=${(await pool.query('SELECT block_id FROM rooms WHERE id = $1', [roomId])).rows[0].block_id}`);
    assert.equal(options.body.data.find((r) => r.id === roomId).free, 0);
  });
  it('edits a registered student and keeps the roster in step; email changes need confirmation', async () => {
    const userId = (await pool.query(`SELECT user_id FROM students WHERE register_number = '26MAN0001'`)).rows[0].user_id;
    assert.equal((await api.patch(admin, `/api/admin/students/${userId}`, { email: 'new.manual@dsu.test' })).status, 422);
    const ok = await api.patch(admin, `/api/admin/students/${userId}`, { email: 'new.manual@dsu.test', confirmEmailChange: true, batch: '2026' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const { rows } = await pool.query(`SELECT u.email, s.batch, sr.email AS roster_email FROM users u JOIN students s ON s.user_id = u.id JOIN student_registry sr ON sr.id = s.registry_id WHERE u.id = $1`, [userId]);
    assert.deepEqual(rows[0], { email: 'new.manual@dsu.test', batch: '2026', roster_email: 'new.manual@dsu.test' });
    assert.equal((await api.patch(admin, `/api/admin/students/${userId}`, { registerNumber: 'X123' })).status, 422);
  });
});

describe('Student analytics and reports', () => {
  it('returns real student KPIs and charts, scoped by role, with no personal data', async () => {
    const res = await api.get(admin, '/api/reports/students?preset=this_year');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const k = Object.fromEntries(res.body.data.kpis.map((x) => [x.key, x.value]));
    const { rows } = await pool.query(`SELECT count(*) FROM student_registry sr WHERE source = 'excel' AND NOT EXISTS (SELECT 1 FROM students s WHERE s.registry_id = sr.id OR s.register_number = sr.register_number)`);
    assert.equal(k.excel, Number(rows[0].count));
    assert.ok(k.total >= k.excel + k.qr);
    assert.ok(k.occupancy > 0 && k.occupancy <= 100);
    assert.ok(res.body.data.hostels.some((h) => h.key === 'ABH'));
    assert.ok(res.body.data.imports.some((m) => m.imported >= 5000));
    assert.ok(!/@dsu\.test|@example\.com/.test(JSON.stringify(res.body.data)), 'aggregates only');
    const scoped = await api.get(warden, '/api/reports/students?preset=this_year');
    assert.ok(scoped.body.data.hostels.every((h) => h.key === 'ABH'), 'a warden sees only their hostel');
    assert.equal((await api.get(await loginAs(app, '22CSE1001'), '/api/reports/students')).status, 403);
  });
  it('renders the student summary PDF used by scheduled reports', async () => {
    const { collectReportData } = await import('../src/modules/analytics/analytics.jobs.js');
    const { renderReportPdf, reportFileName } = await import('../src/modules/analytics/analytics.pdf.js');
    const data = await collectReportData('students', { preset: 'this_month' }, { all: true });
    assert.ok(data.students.kpis.length >= 13);
    const pdf = await renderReportPdf('students', data, { title: 'Student Summary Report', period: data.period, generatedAt: new Date(), generatedBy: 'Test', filterText: 'All' });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    assert.equal(reportFileName('manual', 'students', { start: '2026-12-01', end: '2026-12-31' }), 'DSU_Student_Summary_Report_2026-12-01_to_2026-12-31.pdf');
  });
});

describe('Mapping and label refinements', () => {
  it('treats "E-mail" spellings as email but still only suggests near-misses', () => {
    assert.equal(normaliseHeader('E-mail ID'), 'email id');
    assert.equal(normaliseHeader('E Mail'), 'email');
    const [email, near] = autoMap([{ index: 0, header: 'E-mail ID', samples: ['a@b.co'] }, { index: 1, header: 'Emial', samples: ['a@b.co'] }]);
    assert.equal(email.status, 'mapped');
    assert.notEqual(near.status, 'mapped', 'a misspelling is never mapped automatically');
  });
  it('labels account status and source groups for people, not with raw keys', async () => {
    const res = await api.get(admin, '/api/reports/students?preset=this_year');
    const labels = [...res.body.data.accountStatus, ...res.body.data.sources].map((g) => g.label);
    assert.ok(labels.includes('Awaiting registration') && labels.includes('Excel import'), labels.join(','));
    assert.ok(!labels.some((l) => /_/.test(l)));
  });
});

describe('outpass columns in the import', () => {
  const OUT = [...HEADER, 'Section', 'School', 'Mentor', 'HOD', 'Dean', 'Warden'];
  const row = (i, out, overrides) => [...student(i, overrides), ...out];

  it('assigns the mentor, stores the section and checks the mapped authorities', async () => {
    const file = workbook([OUT,
      row(900, ['Section b', 'SET', 'men-cse', 'Dr. B. Ramesh', 'dean.set@example.com', 'WRD-ABH'], { room: 'G01' }),
      row(901, ['', '', '', '', '', ''], { room: 'G02' })]);
    const { id, session } = await importAll(file);
    assert.equal(session.summary.readyToImport, 2, JSON.stringify(await rowsOf(id)));
    assert.equal((await confirm(id)).status, 202);
    const { rows } = await pool.query(
      `SELECT sr.section, u.full_name AS mentor FROM student_registry sr LEFT JOIN mentor_assignments m ON m.registry_id = sr.id AND m.ended_at IS NULL LEFT JOIN users u ON u.id = m.mentor_id
        WHERE sr.register_number IN ('26IMP0900', '26IMP0901') ORDER BY sr.register_number`);
    assert.deepEqual(rows, [{ section: 'B', mentor: 'Dr. N. Kavitha' }, { section: null, mentor: null }]);
  });

  it('reports unknown, ambiguous and mismatching faculty per row and imports none of them', async () => {
    await pool.query("UPDATE users SET full_name = 'T. Arul' WHERE id = (SELECT user_id FROM management_staff WHERE employee_code = 'MEN-CSE')");
    const file = workbook([OUT,
      row(910, ['A', '', 'Dr. N. Kavith', '', '', '']), // a near miss is not guessed
      row(911, ['A', '', 'T. Arul', '', '', '']),
      row(912, ['A', '', '', 'HOD-IT', '', '']),
      row(913, ['A', 'School of Magic', '', '', '', '']),
      row(914, ['A', '', '', '', '', 'WRD-NGH']),
      row(915, ['A B C', '', '', '', '', ''])]);
    const { id, session } = await importAll(file);
    await pool.query("UPDATE users SET full_name = 'Dr. N. Kavitha' WHERE id = (SELECT user_id FROM management_staff WHERE employee_code = 'MEN-CSE')");
    const codes = (await rowsOf(id)).map((r) => r.issues.find((i) => i.severity === 'error')?.code);
    assert.deepEqual(codes, ['unknown_faculty', 'ambiguous_faculty', 'authority_mismatch', 'unknown_school', 'authority_mismatch', 'invalid_format']);
    assert.equal(session.summary.readyToImport, 0);
    assert.equal(session.summary.unresolvedFaculty, 5);
  });

  it('changes the mentor of an existing student only after approval', async () => {
    const file = workbook([OUT, row(900, ['B', '', 'MEN-IT', '', '', ''], { room: 'G01' })]);
    const { id } = await importAll(file, { mode: 'update' });
    const [r] = await rowsOf(id);
    assert.equal(r.status, 'update');
    assert.equal(r.changes.mentor.incomingLabel, 'T. Arul');
    assert.equal(r.changes.mentor.approved, false);
    assert.equal((await api.patch(admin, `/api/admin/student-imports/${id}/rows/${r.id}`, { approve: { mentor: true } })).status, 200);
    assert.equal((await confirm(id)).status, 202);
    const { rows } = await pool.query(
      `SELECT u.full_name FROM mentor_assignments m JOIN student_registry sr ON sr.id = m.registry_id JOIN users u ON u.id = m.mentor_id WHERE sr.register_number = '26IMP0900' AND m.ended_at IS NULL`);
    assert.deepEqual(rows, [{ full_name: 'T. Arul' }]);
  });
});
