// Regression tests for the bugs in AUDIT_REPORT.md (2026-12-07).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { bearer, loginAs, makePng } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

// Most production databases run in UTC. Connections open lazily, so this applies to every query below.
process.env.PGOPTIONS = '-c TimeZone=UTC';

const app = createApp();
const tokens = {};
let catalogue;

const api = {
  get: (who, url) => request(app).get(url).set(bearer(tokens[who])),
  post: (who, url, body = {}) => request(app).post(url).set(bearer(tokens[who])).send(body),
  put: (who, url, body = {}) => request(app).put(url).set(bearer(tokens[who])).send(body),
};
const idOf = async (sql, value) => (await pool.query(sql, [value])).rows[0].id;
const staffId = (code) => idOf('SELECT user_id AS id FROM maintenance_staff WHERE staff_code = $1', code);
const managerId = (code) => idOf('SELECT user_id AS id FROM management_staff WHERE employee_code = $1', code);
const studentId = (reg) => idOf('SELECT user_id AS id FROM students WHERE register_number = $1', reg);

function withPhotos(who, url, count, fields = {}) {
  const req = request(app).post(url).set(bearer(tokens[who]));
  for (const [key, value] of Object.entries(fields)) req.field(key, String(value));
  for (let i = 0; i < count; i += 1) req.attach('images', makePng(8, 8), { filename: `photo${i}.png`, contentType: 'image/png' });
  return req;
}

async function raise(extra = {}) {
  const category = catalogue.find((c) => c.name === 'Electrical');
  const problem = category.problems.find((p) => p.title === 'Fan not working');
  const res = await api.post('student', '/api/student/complaints', { categoryId: category.id, problemId: problem.id, priority: 'low', ...extra });
  assert.equal(res.status, 201);
  return res.body.data;
}

/** Assign to STF-E01, who accepts and starts. */
async function startWork(id) {
  assert.equal((await api.post('admin', `/api/admin/complaints/${id}/assign`, { staffId: await staffId('STF-E01') })).status, 200);
  assert.equal((await api.post('staff', `/api/staff/complaints/${id}/accept`)).status, 200);
  const started = await api.post('staff', `/api/staff/complaints/${id}/start`);
  assert.equal(started.status, 200);
  return started.body.data;
}

const createDepartment = async (name, code) => {
  const res = await api.post('admin', '/api/admin/departments', { name, code, kind: 'general' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return pool.query('SELECT id FROM departments WHERE code = $1', [code]).then((r) => r.rows[0].id);
};

before(async () => {
  await resetTestDatabase();
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post('admin', '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });
  tokens.student = await loginAs(app, '22CSE1001'); // NGH
  tokens.staff = await loginAs(app, 'STF-E01');
  tokens.warden = await loginAs(app, 'WRD-NGH');
  tokens.estate = await loginAs(app, 'EST-01');
  tokens.supervisor = await loginAs(app, 'SUP-MNT');
  catalogue = (await api.get('student', '/api/student/complaint-options')).body.data.categories;
});
after(closePool);

describe('Photo limit applies to each round of work', () => {
  let id;

  it('staff can add a full set of photos again after the work is sent back', async () => {
    id = (await raise()).id;
    assert.equal((await startWork(id)).completionPhotosRemaining, 5);
    const done = await withPhotos('staff', `/api/staff/complaints/${id}/complete`, 5, { note: 'Replaced the capacitor' });
    assert.equal(done.status, 200);
    assert.equal(done.body.data.completionPhotosRemaining, 0);

    assert.equal((await api.post('supervisor', `/api/manage/complaints/${id}/rework`, { note: 'Still noisy, check the bearing' })).status, 200);
    assert.equal((await api.get('staff', `/api/staff/complaints/${id}`)).body.data.completionPhotosRemaining, 5);
    const partial = await withPhotos('staff', `/api/staff/complaints/${id}/photos`, 3);
    assert.equal(partial.status, 200);
    assert.equal(partial.body.data.completionPhotosRemaining, 2);
    assert.equal(partial.body.data.images.completion.length, 8, 'photos of the first round are kept');
  });

  it('still refuses more than the limit within one round', async () => {
    const tooMany = await withPhotos('staff', `/api/staff/complaints/${id}/photos`, 3);
    assert.equal(tooMany.status, 422);
    assert.ok(tooMany.body.error.details.fields.images);
  });

  it('a student can add photos to every reopen, and staff to the work that follows', async () => {
    for (const round of [1, 2]) {
      const complete = await withPhotos('staff', `/api/staff/complaints/${id}/complete`, round === 1 ? 2 : 5, { note: 'Done' });
      assert.equal(complete.status, 200, `round ${round} completion`);
      assert.equal((await api.post('supervisor', `/api/manage/complaints/${id}/approve`)).status, 200);
      const reopened = await withPhotos('student', `/api/student/complaints/${id}/reopen`, 5, { reason: 'It stopped working again' });
      assert.equal(reopened.status, 200, `reopen ${round}`);
      assert.equal(reopened.body.data.images.reopen.length, 5 * round);
      assert.equal((await startWork(id)).completionPhotosRemaining, 5);
    }
  });
});

describe('Forwarding', () => {
  let noSupervisorDept;
  before(async () => {
    noSupervisorDept = await createDepartment('Furniture Works', 'FURN');
  });

  it('drops a supervisor who does not cover the new department, so management sees it has none', async () => {
    const complaint = await raise();
    assert.equal(complaint.supervisor.fullName, 'P. Senthil');
    const res = await api.post('warden', `/api/manage/complaints/${complaint.id}/forward`, { departmentId: noSupervisorDept });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.department.id, noSupervisorDept);
    assert.equal(res.body.data.supervisor, null);
    assert.equal((await api.get('supervisor', `/api/manage/complaints/${complaint.id}`)).status, 404, 'no longer theirs');
    const waiting = await api.get('admin', '/api/admin/complaints?noSupervisor=true');
    assert.ok(waiting.body.data.some((c) => c.id === complaint.id));
  });

  it('keeps the current supervisor when they cover the new department too', async () => {
    const shared = await createDepartment('Shared Works', 'SHRD');
    await pool.query('INSERT INTO management_department_scopes (user_id, department_id) VALUES ($1, $2)', [await managerId('SUP-MNT'), shared]);
    const complaint = await raise();
    const res = await api.post('admin', `/api/admin/complaints/${complaint.id}/forward`, { departmentId: shared });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.supervisor.fullName, 'P. Senthil');
  });

  it('uses the default supervisor of the new department', async () => {
    const complaint = await raise();
    const food = await idOf('SELECT id FROM departments WHERE name = $1', 'Food Services (Mess)');
    const res = await api.post('admin', `/api/admin/complaints/${complaint.id}/forward`, { departmentId: food });
    assert.equal(res.body.data.supervisor.fullName, 'A. Nirmala');
  });

  it('a manager who forwards a complaint out of their own departments gets a success, not "not found"', async () => {
    const complaint = await raise();
    const estate = await managerId('EST-01');
    await pool.query('INSERT INTO management_department_scopes (user_id, department_id) VALUES ($1, $2)', [estate, complaint.department.id]);
    try {
      const res = await api.post('estate', `/api/manage/complaints/${complaint.id}/forward`, { departmentId: noSupervisorDept });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.data, {
        id: complaint.id,
        ticketId: complaint.ticketId,
        leftScope: true,
        department: { id: noSupervisorDept, name: 'Furniture Works' },
        supervisor: null,
      });
      assert.equal((await api.get('estate', `/api/manage/complaints/${complaint.id}`)).status, 404, 'scope is still enforced');
      assert.equal((await api.get('admin', `/api/admin/complaints/${complaint.id}`)).body.data.department.id, noSupervisorDept);
    } finally {
      await pool.query('DELETE FROM management_department_scopes WHERE user_id = $1', [estate]);
    }
  });
});

describe('Counts match the lists they open', () => {
  it('the analytics "Reopened" card links to every complaint it counts', async () => {
    // The photo test reopened a complaint that is now in progress again, so status alone would miss it.
    const { kpis, period } = (await api.get('admin', '/api/reports/dashboard?fresh=1')).body.data;
    const card = kpis.find((k) => k.key === 'reopened');
    assert.equal(card.value, 1);
    const query = new URLSearchParams({ from: period.start, to: period.end, ...card.drill });
    assert.equal((await api.get('admin', `/api/admin/complaints?${query}`)).body.meta.total, card.value);
  });

  it('the dashboard "Resolved" count equals group=resolved, including verified and closed', async () => {
    const complaint = await raise();
    await startWork(complaint.id);
    await withPhotos('staff', `/api/staff/complaints/${complaint.id}/complete`, 0, { note: 'Done' });
    await api.post('supervisor', `/api/manage/complaints/${complaint.id}/approve`);
    assert.equal((await api.post('student', `/api/student/complaints/${complaint.id}/confirm`)).body.data.status, 'verified');
    const { cards } = (await api.get('admin', '/api/admin/dashboard')).body.data;
    assert.ok(cards.resolved >= 1);
    assert.equal((await api.get('admin', '/api/admin/complaints?group=resolved')).body.meta.total, cards.resolved);
  });
});

describe('Report filter options for maintenance staff', () => {
  it('returns categories but not the hostel layout or other staff', async () => {
    const res = await api.get('staff', '/api/reports/options');
    assert.equal(res.status, 200);
    assert.ok(res.body.data.categories.length > 0);
    assert.deepEqual([res.body.data.hostels, res.body.data.blocks, res.body.data.floors], [[], [], []]);
    assert.deepEqual(res.body.data.staff.map((s) => s.id), [await staffId('STF-E01')]);
    assert.equal((await api.get('student', '/api/reports/options')).status, 403);
    assert.ok((await api.get('admin', '/api/reports/options')).body.data.hostels.length > 0);
  });
});

describe('Invalid input is a 400, not a 500', () => {
  it('rejects ids above the integer limit and NUL characters', async () => {
    const hugeId = await api.get('admin', '/api/admin/complaints/99999999999');
    assert.equal(hugeId.status, 400);
    assert.equal(hugeId.body.error.code, 'INVALID_INPUT');
    const nul = await api.get('admin', '/api/admin/complaints?search=%00');
    assert.equal(nul.status, 400);
    assert.equal(nul.body.error.code, 'INVALID_INPUT');
  });
});

describe('Date filters use the institution timezone', () => {
  // 2026-03-10 20:00 UTC is 01:30 on 11 March in India.
  let complaint;
  const ids = async (url) => (await api.get('admin', url)).body.data.map((c) => c.id);

  before(async () => {
    complaint = await raise();
    await pool.query("UPDATE complaints SET created_at = '2026-03-10T20:00:00Z' WHERE id = $1", [complaint.id]);
  });

  it('runs against a UTC database session', async () => {
    assert.equal((await pool.query('SHOW TimeZone')).rows[0].TimeZone, 'UTC');
  });

  it('lists a complaint raised at 01:30 under that day', async () => {
    assert.deepEqual(await ids('/api/admin/complaints?from=2026-03-11&to=2026-03-11'), [complaint.id]);
    assert.deepEqual(await ids('/api/admin/complaints?from=2026-03-10&to=2026-03-10'), []);
  });

  it('counts it in the right month on the dashboard and in reports', async () => {
    // 01:30 on the 1st of last month in India: still the month before in UTC.
    const { rows } = await pool.query(
      `WITH m AS (SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '1 month' AS start)
       UPDATE complaints c SET created_at = (m.start + interval '90 minutes') AT TIME ZONE 'Asia/Kolkata' FROM m WHERE c.id = $1
       RETURNING to_char(m.start, 'YYYY-MM') AS month, to_char(m.start - interval '1 month', 'YYYY-MM') AS earlier`,
      [complaint.id],
    );
    const { month, earlier } = rows[0];
    const submitted = (list) => [earlier, month].map((key) => list.find((row) => row.month === key)?.submitted);
    const report = (await api.get('admin', `/api/admin/reports?from=${earlier}-01&to=${month}-28`)).body.data;
    assert.deepEqual(submitted(report.monthly), [0, 1]);
    const dashboard = (await api.get('admin', '/api/admin/dashboard')).body.data;
    assert.deepEqual(submitted(dashboard.charts.monthly), [0, 1]);
  });
});

describe('Deactivating a student', () => {
  it('frees the bed, keeps the room history and records the room in the audit log', async () => {
    const id = await studentId('21ITE1007');
    const { room } = (await api.get('admin', `/api/admin/students/${id}`)).body.data;
    const occupied = async () => (await api.get('admin', `/api/admin/rooms?hostelId=${room.hostel.id}&pageSize=100`)).body.data.find((r) => r.id === room.id).occupied;
    const before = await occupied();

    const res = await api.post('admin', `/api/admin/students/${id}/deactivate`, { reason: 'Left the college', academicStatus: 'discontinued' });
    assert.equal(res.status, 200);
    assert.equal(await occupied(), before - 1);

    const { rows } = await pool.query('SELECT room_id, vacated_at, vacated_by FROM room_assignments WHERE student_id = $1', [id]);
    assert.equal(rows.length, 1, 'the assignment is ended, not deleted');
    assert.equal(rows[0].room_id, room.id);
    assert.ok(rows[0].vacated_at && rows[0].vacated_by);
    const audit = (await pool.query("SELECT * FROM admin_audit_logs WHERE action = 'student.deactivated' ORDER BY id DESC LIMIT 1")).rows[0];
    assert.match(JSON.stringify(audit), new RegExp(`Room ${room.roomNumber}`));

    // They don't count as, or get offered as, a student who needs a room.
    const waiting = await api.get('admin', '/api/admin/students?roomStatus=unassigned&registration=all&pageSize=100');
    assert.ok(!waiting.body.data.some((s) => s.registerNumber === '21ITE1007'));
    const summary = (await api.get('admin', '/api/admin/students/summary')).body.data;
    assert.equal(waiting.body.meta.total, summary.without_room);
    const assign = await api.post('admin', `/api/admin/rooms/${room.id}/students`, { studentId: id });
    assert.equal(assign.status, 409);
    assert.equal(assign.body.error.code, 'STUDENT_DEACTIVATED');

    const back = await api.post('admin', `/api/admin/students/${id}/reactivate`, { reason: 'Re-admitted' });
    assert.equal(back.status, 200);
    assert.equal((await api.get('admin', `/api/admin/students/${id}`)).body.data.room, null, 'an admin assigns a room again');
  });

  it('suspending keeps the bed', async () => {
    const id = await studentId('22CSE1001');
    assert.equal((await api.post('admin', `/api/admin/students/${id}/status`, { status: 'suspended', reason: 'Disciplinary' })).status, 200);
    const open = await pool.query('SELECT 1 FROM room_assignments WHERE student_id = $1 AND vacated_at IS NULL', [id]);
    assert.equal(open.rows.length, 1);
  });
});
