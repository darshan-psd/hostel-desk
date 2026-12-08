// How modules and roles depend on each other, and the removal of the complaint-limit module.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { bearer, loginAs } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
const tokens = {};
let catalogue;

const api = {
  get: (who, url) => request(app).get(url).set(bearer(tokens[who])),
  post: (who, url, body = {}) => request(app).post(url).set(bearer(tokens[who])).send(body),
  put: (who, url, body = {}) => request(app).put(url).set(bearer(tokens[who])).send(body),
  del: (who, url) => request(app).delete(url).set(bearer(tokens[who])),
};
const idOf = async (sql, value) => (await pool.query(sql, [value])).rows[0].id;
const staffId = (code) => idOf('SELECT user_id AS id FROM maintenance_staff WHERE staff_code = $1', code);
const managerId = (code) => idOf('SELECT user_id AS id FROM management_staff WHERE employee_code = $1', code);
const departmentOf = async (name) => catalogue.find((c) => c.name === name).departmentId;
const total = async (who, query) => (await api.get(who, `/api/manage/complaints?${query}`)).body.meta.total;
const notificationsOf = async (who) => (await api.get(who, '/api/notifications?pageSize=100')).body.data.items;

async function raise(name = 'Electrical', title = 'Fan not working', priority = 'low') {
  const category = catalogue.find((c) => c.name === name);
  const problem = category.problems.find((p) => p.title === title);
  const res = await api.post('student', '/api/student/complaints', { categoryId: category.id, problemId: problem.id, priority });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

let nextStaff = 0;
async function addStaff(fields = {}) {
  nextStaff += 1;
  const res = await api.post('admin', '/api/admin/staff', {
    fullName: `New Staff ${nextStaff}`,
    staffCode: `STF-N${nextStaff}`,
    email: `new.staff${nextStaff}@example.com`,
    mobile: `98765100${String(nextStaff).padStart(2, '0')}`,
    availability: 'available',
    ...fields,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.staff;
}

before(async () => {
  await resetTestDatabase();
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post('admin', '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });
  tokens.student = await loginAs(app, '22CSE1001');
  tokens.staff = await loginAs(app, 'STF-E01');
  tokens.warden = await loginAs(app, 'WRD-NGH');
  tokens.estate = await loginAs(app, 'EST-01');
  tokens.supervisor = await loginAs(app, 'SUP-MNT');
  catalogue = (await api.get('admin', '/api/admin/complaints/lookups')).body.data.categories.map((c) => ({ ...c }));
});
after(closePool);

describe('Staff → department → supervisor', () => {
  const visibleTo = async (who) => (await api.get(who, '/api/manage/complaints/lookups')).body.data.staff.map((s) => s.staffCode);

  it('links new staff to the chosen department, so its supervisor can assign them', async () => {
    const electrical = await departmentOf('Electrical');
    const countBefore = (await api.get('admin', '/api/admin/departments')).body.data.find((d) => d.id === electrical).staffCount;
    const staff = await addStaff({ departmentId: electrical, specialization: 'Electrician' });
    assert.equal(staff.departmentId, electrical);
    assert.equal(staff.specialization, 'Electrician');
    assert.ok((await visibleTo('supervisor')).includes(staff.staffCode));
    const countAfter = (await api.get('admin', '/api/admin/departments')).body.data.find((d) => d.id === electrical).staffCount;
    assert.equal(countAfter, countBefore + 1);
    const dashboard = (await api.get('supervisor', '/api/manage/dashboard')).body.data;
    assert.ok(dashboard.teamWorkload.some((s) => s.staffCode === staff.staffCode), 'shown in the team workload');
    const list = (await api.get('admin', `/api/admin/staff?departmentId=${electrical}&pageSize=100`)).body.data;
    assert.ok(list.some((s) => s.staffCode === staff.staffCode));

    const complaint = await raise();
    const assigned = await api.post('supervisor', `/api/manage/complaints/${complaint.id}/assign`, { staffId: staff.id });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  });

  it('falls back to the category’s department and keeps it on later edits', async () => {
    const category = catalogue.find((c) => c.name === 'Plumbing');
    const staff = await addStaff({ categoryId: category.id });
    assert.equal(staff.departmentId, category.departmentId);
    const { id, fullName, staffCode, email, mobile } = staff;
    const edit = (extra) => api.put('admin', `/api/admin/staff/${id}`, { fullName, staffCode, email, mobile, categoryId: category.id, ...extra });
    assert.equal((await edit({})).body.data.departmentId, category.departmentId);
    const moved = await edit({ departmentId: await departmentOf('Electrical') });
    assert.equal(moved.body.data.departmentId, await departmentOf('Electrical'));
    assert.equal((await edit({ departmentId: null })).body.data.departmentId, null);
    assert.equal((await edit({ departmentId: 999999 })).status, 422);
  });

  it('lets supervisors assign general staff who have no department', async () => {
    const staff = await addStaff();
    assert.equal(staff.departmentId, null);
    assert.ok((await visibleTo('supervisor')).includes(staff.staffCode));
  });

  it('migration 007 links staff saved before the fix, without overwriting existing links', async () => {
    const plumbing = catalogue.find((c) => c.name === 'Plumbing');
    const byCategory = await addStaff({ categoryId: plumbing.id });
    const byName = await addStaff();
    const { rows } = await pool.query('SELECT id, name FROM departments WHERE id = $1', [await departmentOf('Electrical')]);
    await pool.query('UPDATE maintenance_staff SET department_id = NULL WHERE user_id = $1', [byCategory.id]);
    await pool.query('UPDATE maintenance_staff SET department_id = NULL, department = $2 WHERE user_id = $1', [byName.id, rows[0].name.toUpperCase()]);
    const linkedBefore = (await pool.query("SELECT department_id FROM maintenance_staff WHERE staff_code = 'STF-E01'")).rows[0].department_id;

    await pool.query(await readFile(new URL('../src/db/migrations/007_staff_departments.sql', import.meta.url), 'utf8'));
    const linked = async (id) => (await pool.query('SELECT department_id FROM maintenance_staff WHERE user_id = $1', [id])).rows[0].department_id;
    assert.equal(await linked(byCategory.id), plumbing.departmentId);
    assert.equal(await linked(byName.id), rows[0].id);
    assert.equal(await linked(await staffId('STF-E01')), linkedBefore);
  });
});

describe('Dashboard numbers match the lists they open', () => {
  it('today, escalated, without supervisor and priority', async () => {
    await raise('Plumbing', 'Tap not working', 'high');
    const finished = await raise('Electrical', 'Fan not working', 'high');
    await api.post('admin', `/api/admin/complaints/${finished.id}/escalate`, { reason: 'Needs senior attention' });
    await api.post('admin', `/api/admin/complaints/${finished.id}/cancel`, { reason: 'Raised by mistake' });
    const data = (await api.get('admin', '/api/manage/dashboard')).body.data;
    assert.match(data.today, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(await total('admin', `from=${data.today}&to=${data.today}`), data.cards.today);
    assert.equal(await total('admin', 'group=open&escalated=true'), data.cards.escalated);
    assert.equal(await total('admin', 'group=open&noSupervisor=true'), data.cards.noSupervisor);
    assert.equal(await total('admin', 'group=open&priority=high'), data.charts.byPriority.high);
    assert.ok((await total('admin', 'priority=high')) > data.charts.byPriority.high, 'the finished one is only in the unfiltered list');
  });

  it('floor and worked-by filters match the analytics filters', async () => {
    const complaint = await raise();
    const first = await staffId('STF-E01');
    await api.post('admin', `/api/admin/complaints/${complaint.id}/assign`, { staffId: first });
    await api.post('admin', `/api/admin/complaints/${complaint.id}/assign`, { staffId: await staffId('STF-P01') });
    const floorId = (await pool.query('SELECT r.floor_id FROM complaints c JOIN rooms r ON r.id = c.room_id WHERE c.id = $1', [complaint.id])).rows[0].floor_id;
    for (const [list, analytics] of [[`workedById=${first}`, `staffId=${first}`], [`floorId=${floorId}`, `floorId=${floorId}`]]) {
      const report = (await api.get('admin', `/api/reports/dashboard?preset=last_30_days&fresh=1&${analytics}`)).body.data;
      assert.ok(report.summary.total > 0);
      assert.equal(await total('admin', `${list}&from=${report.period.start}&to=${report.period.end}`), report.summary.total);
    }
    assert.ok((await total('admin', `staffId=${first}`)) < (await total('admin', `workedById=${first}`)), 'staffId is the current assignee only');
  });
});

describe('Notifications only link to complaints the recipient can open', () => {
  const statusOf = (link) => api.get('staff', `/api/staff/complaints/${link.split('/').pop()}`);

  it('staff who lost a complaint get no link; their other links open', async () => {
    const reassigned = await raise();
    await api.post('admin', `/api/admin/complaints/${reassigned.id}/assign`, { staffId: await staffId('STF-E01') });
    await api.post('admin', `/api/admin/complaints/${reassigned.id}/assign`, { staffId: await staffId('STF-P01') });
    const cancelled = await raise();
    await api.post('admin', `/api/admin/complaints/${cancelled.id}/assign`, { staffId: await staffId('STF-E01') });
    await api.post('admin', `/api/admin/complaints/${cancelled.id}/cancel`, { reason: 'Raised by mistake' });

    const items = await notificationsOf('staff');
    const away = items.find((n) => n.type === 'complaint.reassigned_away' && n.complaintId === reassigned.id);
    const gone = items.find((n) => n.type === 'complaint.cancelled' && n.complaintId === cancelled.id);
    assert.equal(away.link, null);
    assert.equal(gone.link, null);
  });

  it('keeps the link for staff who completed work on it', async () => {
    const complaint = await raise();
    await api.post('admin', `/api/admin/complaints/${complaint.id}/assign`, { staffId: await staffId('STF-E01') });
    await api.post('staff', `/api/staff/complaints/${complaint.id}/accept`);
    await api.post('staff', `/api/staff/complaints/${complaint.id}/start`);
    await api.post('staff', `/api/staff/complaints/${complaint.id}/complete`, { note: 'Done' });
    await api.post('admin', `/api/admin/complaints/${complaint.id}/cancel`, { reason: 'Duplicate of another complaint' });
    const gone = (await notificationsOf('staff')).find((n) => n.type === 'complaint.cancelled' && n.complaintId === complaint.id);
    assert.ok(gone.link);
    assert.equal((await statusOf(gone.link)).status, 200);
  });
});

describe('Deactivated supervisor', () => {
  it('their open complaints show as without a supervisor, and admins are asked to verify the work', async () => {
    const complaint = await raise();
    await api.post('admin', `/api/admin/complaints/${complaint.id}/assign`, { staffId: await staffId('STF-E01') });
    await api.post('staff', `/api/staff/complaints/${complaint.id}/accept`);
    await api.post('staff', `/api/staff/complaints/${complaint.id}/start`);
    const before = (await api.get('admin', '/api/manage/dashboard')).body.data.cards.noSupervisor;

    const supervisorId = await managerId('SUP-MNT');
    assert.equal((await api.post('admin', `/api/admin/users/${supervisorId}/status`, { isActive: false })).status, 200);
    const after = (await api.get('admin', '/api/manage/dashboard')).body.data.cards.noSupervisor;
    assert.ok(after > before);
    assert.equal(await total('admin', 'group=open&noSupervisor=true'), after);
    const detail = (await api.get('admin', `/api/admin/complaints/${complaint.id}`)).body.data;
    assert.equal(detail.supervisor.isActive, false);

    await api.post('staff', `/api/staff/complaints/${complaint.id}/complete`, { note: 'Fan replaced' });
    const asked = (await notificationsOf('admin')).some((n) => n.type === 'complaint.awaiting_review' && n.complaintId === complaint.id);
    assert.ok(asked, 'somebody who can act is told');
    await api.post('admin', `/api/admin/users/${supervisorId}/status`, { isActive: true });
  });
});

describe('Deleting a department', () => {
  it('is refused while it is someone’s only department, because none means all', async () => {
    const created = await api.post('admin', '/api/admin/departments', { name: 'Gardening', code: 'GDN', kind: 'general' });
    const id = created.body.data.id;
    const user = await api.post('admin', '/api/admin/users', {
      role: 'estate_manager',
      fullName: 'Garden Manager',
      employeeCode: 'EST-GDN',
      email: 'garden.manager@example.com',
      mobile: '9876512345',
      designation: 'Estate Manager',
      departmentIds: [id],
    });
    assert.equal(user.status, 201, JSON.stringify(user.body));
    const refused = await api.del('admin', `/api/admin/departments/${id}`);
    assert.equal(refused.status, 409);
    assert.match(refused.body.error.message, /Garden Manager/);

    const updated = await request(app).patch(`/api/admin/users/${user.body.data.user.id}`).set(bearer(tokens.admin))
      .send({ departmentIds: [id, await departmentOf('Electrical')] });
    assert.equal(updated.status, 200);
    assert.equal((await api.del('admin', `/api/admin/departments/${id}`)).status, 200);
    const { rows } = await pool.query('SELECT department_id FROM management_department_scopes WHERE user_id = $1', [user.body.data.user.id]);
    assert.deepEqual(rows.map((r) => r.department_id), [await departmentOf('Electrical')]);
  });
});

describe('Complaint-limit module is gone', () => {
  it('has no endpoints, settings or dashboard data', async () => {
    assert.equal((await api.get('admin', '/api/admin/complaint-limits')).status, 404);
    assert.equal((await api.get('warden', '/api/manage/complaint-limits')).status, 404);
    assert.equal('complaintLimits' in (await api.get('admin', '/api/admin/settings')).body.data, false);
    assert.equal('complaintLimits' in (await api.get('warden', '/api/manage/dashboard')).body.data, false);
    assert.equal('restriction' in (await api.get('student', '/api/student/complaint-options')).body.data, false);
  });

  it('a student restricted earlier can raise complaints again', async () => {
    await pool.query("UPDATE students SET complaint_restricted = TRUE, complaint_restriction_reason = 'old' WHERE register_number = '22CSE1001'");
    await raise();
  });

  it('old notifications stay readable but no longer link to the removed page', async () => {
    await pool.query(
      `INSERT INTO notifications (user_id, type, title, message, link)
       SELECT user_id, 'student.complaint_limit_exceeded', 'Complaint limit exceeded', 'Old alert', '/admin/complaint-limits' FROM admins`,
    );
    const old = (await notificationsOf('admin')).find((n) => n.type === 'student.complaint_limit_exceeded');
    assert.equal(old.title, 'Complaint limit exceeded');
    assert.equal(old.link, null);
  });
});
