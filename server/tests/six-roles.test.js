import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { autoCloseComplaints } from '../src/jobs/autoClose.js';
import { processReportDeliveries, runScheduledReport } from '../src/modules/monthly-reports/monthlyReports.service.js';
import { runGraduationCheck } from '../src/modules/students/students.lifecycle.service.js';
import { clearSettingsCache } from '../src/modules/settings/settings.service.js';
import { testOutbox } from '../src/integrations/email/index.js';
import { bearer, loginAs, makePng } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
const YEAR = new Date().getFullYear();
const tokens = {};
let catalogue;
let food; // Food complaint (Priya, NGH)
let laundry;

const api = {
  get: (who, url) => request(app).get(url).set(bearer(tokens[who])),
  post: (who, url, body = {}) => request(app).post(url).set(bearer(tokens[who])).send(body),
  put: (who, url, body = {}) => request(app).put(url).set(bearer(tokens[who])).send(body),
  patch: (who, url, body = {}) => request(app).patch(url).set(bearer(tokens[who])).send(body),
};
const userId = async (sql, value) => (await pool.query(sql, [value])).rows[0].user_id;
const staffId = (code) => userId('SELECT user_id FROM maintenance_staff WHERE staff_code = $1', code);
const studentId = (reg) => userId('SELECT user_id FROM students WHERE register_number = $1', reg);
const notificationTypes = async (who) => (await api.get(who, '/api/notifications?pageSize=100')).body.data.items.map((n) => n.type);
const pick = (categoryName, title) => {
  const category = catalogue.find((c) => c.name === categoryName);
  return { category, problem: category.problems.find((p) => p.title === title) };
};
function submit(who, fields, files = []) {
  const req = request(app).post('/api/student/complaints').set(bearer(tokens[who]));
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) req.field(key, String(value));
  for (const file of files) req.attach('images', file, { filename: 'photo.png', contentType: 'image/png' });
  return req;
}

before(async () => {
  await resetTestDatabase();
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post('admin', '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });
  tokens.student = await loginAs(app, '22CSE1001'); // Priya — NGH / A / 101
  tokens.wardenNgh = await loginAs(app, 'WRD-NGH');
  tokens.wardenAbh = await loginAs(app, 'WRD-ABH');
  tokens.estate = await loginAs(app, 'EST-01');
  tokens.supMaint = await loginAs(app, 'SUP-MNT');
  tokens.supFood = await loginAs(app, 'SUP-FOOD');
  tokens.supSvc = await loginAs(app, 'SUP-SVC');
  tokens.cook = await loginAs(app, 'STF-K01');
  tokens.electrician = await loginAs(app, 'STF-E01');
  catalogue = (await api.get('student', '/api/student/complaint-options')).body.data.categories;
});
after(closePool);

describe('Food and Laundry complaints', () => {
  it('Food requires a state / menu classification and routes to Food Services and its supervisor', async () => {
    const { category, problem } = pick('Food', 'Food quality issue');
    assert.equal(category.requiresStateClassification, true);
    const missing = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'medium', description: 'Rice undercooked' });
    assert.equal(missing.status, 422);
    assert.ok(missing.body.error.details.fields.stateClassificationId);

    const options = (await api.get('student', '/api/student/complaint-options')).body.data.stateClassifications;
    assert.deepEqual(options.map((s) => s.code), ['TN', 'AP', 'KL']);
    const ap = options.find((s) => s.code === 'AP');
    const res = await submit('student', {
      categoryId: category.id,
      problemId: problem.id,
      priority: 'medium',
      description: 'Food quality issue in the AP mess section.',
      stateClassificationId: ap.id,
    });
    assert.equal(res.status, 201);
    assert.match(res.body.message, /^Complaint submitted successfully\. Your complaint token is HHD-\d{4}-\d{6}\.$/);
    food = res.body.data;
    assert.equal(food.department.name, 'Food Services (Mess)');
    assert.equal(food.supervisor.fullName, 'A. Nirmala');
    assert.equal(food.stateClassification.name, 'Andhra Pradesh');
    assert.ok((await notificationTypes('supFood')).includes('complaint.new'));
    assert.ok(!(await notificationTypes('supMaint')).includes('complaint.new'), 'other supervisors are not told');
  });

  it('Laundry routes to Laundry Services and does not ask for a state', async () => {
    const { category, problem } = pick('Laundry', 'Clothes damaged');
    const res = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'low', description: 'Shirt torn' });
    assert.equal(res.status, 201);
    laundry = res.body.data;
    assert.equal(laundry.department.name, 'Laundry Services');
    assert.equal(laundry.supervisor.fullName, 'M. Joseph');
    assert.equal(laundry.stateClassification, null);
  });

  it('tokens are unique and sequential even when submitted concurrently', async () => {
    const { category, problem } = pick('Electrical', 'Light not working');
    const results = await Promise.all(
      Array.from({ length: 6 }, () => submit('student', { categoryId: category.id, problemId: problem.id, priority: 'low' })),
    );
    const ids = results.map((r) => r.body.data.ticketId);
    assert.ok(ids.every((id) => new RegExp(`^HHD-${YEAR}-\\d{6}$`).test(id)));
    assert.equal(new Set(ids).size, 6);
    const numbers = ids.map((id) => Number(id.slice(-6))).sort((a, b) => a - b);
    assert.deepEqual(numbers, [3, 4, 5, 6, 7, 8]);
  });
});

describe('Role-based access and scope', () => {
  it('rejects anonymous (401), students and staff (403) from the management console', async () => {
    assert.equal((await request(app).get('/api/manage/complaints')).status, 401);
    assert.equal((await api.get('student', '/api/manage/complaints')).status, 403);
    assert.equal((await api.get('cook', '/api/manage/complaints')).status, 403);
    assert.equal((await api.get('wardenNgh', '/api/admin/complaints')).status, 403, 'admin API is admin-only');
  });

  it('wardens only see their hostel; estate managers see every department; supervisors see their own', async () => {
    const ngh = await api.get('wardenNgh', '/api/manage/complaints?pageSize=50');
    assert.equal(ngh.status, 200);
    assert.ok(ngh.body.data.some((c) => c.id === food.id));
    const abh = await api.get('wardenAbh', '/api/manage/complaints?pageSize=50');
    assert.equal(abh.body.data.length, 0);
    assert.equal((await api.get('wardenAbh', `/api/manage/complaints/${food.id}`)).status, 404, 'out of scope looks like not found');

    const estate = await api.get('estate', '/api/manage/complaints?pageSize=50');
    assert.equal(estate.body.meta.total, 8);

    const supFood = await api.get('supFood', '/api/manage/complaints?pageSize=50');
    assert.deepEqual(supFood.body.data.map((c) => c.id), [food.id]);
    assert.equal((await api.get('supMaint', `/api/manage/complaints/${food.id}`)).status, 404);
  });

  it('each role only gets the actions it is allowed', async () => {
    const asWarden = (await api.get('wardenNgh', `/api/manage/complaints/${food.id}`)).body.data;
    assert.ok(!asWarden.actions.includes('assign'));
    assert.ok(asWarden.actions.includes('escalate') && asWarden.actions.includes('forward'));
    const denied = await api.post('wardenNgh', `/api/manage/complaints/${food.id}/assign`, { staffId: await staffId('STF-K01') });
    assert.equal(denied.status, 403);

    const asSupervisor = (await api.get('supFood', `/api/manage/complaints/${food.id}`)).body.data;
    assert.ok(asSupervisor.actions.includes('assign'));
  });

  it('role dashboards are computed over the caller’s scope', async () => {
    const warden = (await api.get('wardenAbh', '/api/manage/dashboard')).body.data;
    assert.equal(warden.cards.total, 0);
    const supFood = (await api.get('supFood', '/api/manage/dashboard')).body.data;
    assert.equal(supFood.cards.total, 1);
    assert.equal(supFood.role, 'supervisor');
    const admin = (await api.get('admin', '/api/manage/dashboard')).body.data;
    assert.equal(admin.cards.total, 8);
    assert.ok(admin.attention);
  });
});

describe('Workflow across roles', () => {
  it('warden escalates; supervisor assigns within the department only', async () => {
    const escalated = await api.post('wardenNgh', `/api/manage/complaints/${food.id}/escalate`, { reason: 'Several students reported the same.' });
    assert.equal(escalated.status, 200);
    assert.equal(escalated.body.data.escalationLevel, 1);
    assert.ok((await notificationTypes('estate')).includes('complaint.escalated'));

    const wrongDept = await api.post('supFood', `/api/manage/complaints/${food.id}/assign`, { staffId: await staffId('STF-E01') });
    assert.equal(wrongDept.status, 422);
    const ok = await api.post('supFood', `/api/manage/complaints/${food.id}/assign`, { staffId: await staffId('STF-K01') });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, 'assigned');
  });

  it('staff complete → supervisor verifies → student confirms → manager closes', async () => {
    await api.post('cook', `/api/staff/complaints/${food.id}/accept`);
    await api.post('cook', `/api/staff/complaints/${food.id}/start`);
    const done = await request(app).post(`/api/staff/complaints/${food.id}/complete`).set(bearer(tokens.cook)).field('note', 'Cook briefed; rice batch replaced.');
    assert.equal(done.body.data.status, 'admin_review');
    assert.ok((await notificationTypes('supFood')).includes('complaint.awaiting_review'));

    const approved = await api.post('supFood', `/api/manage/complaints/${food.id}/approve`, { note: 'Checked at lunch.' });
    assert.equal(approved.body.data.status, 'resolved');
    const confirmed = await api.post('student', `/api/student/complaints/${food.id}/confirm`, { comments: 'Better today.' });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.data.status, 'verified');
    assert.ok(confirmed.body.data.verifiedAt);
    const closed = await api.post('wardenNgh', `/api/manage/complaints/${food.id}/close`, {});
    assert.equal(closed.body.data.status, 'closed');
    assert.ok(closed.body.data.closedAt);
    const events = closed.body.data.timeline.map((e) => e.event);
    for (const event of ['submitted', 'supervisor_assigned', 'escalated', 'staff_assigned', 'work_completed', 'work_verified', 'student_confirmed', 'closed']) {
      assert.ok(events.includes(event), `timeline has ${event}`);
    }
  });
});

describe('Reopening keeps the same complaint and token', () => {
  it('reopens a closed complaint with a reason and photo, preserving dates and history', async () => {
    const before = (await pool.query('SELECT ticket_id, created_at, resolved_at, closed_at FROM complaints WHERE id = $1', [food.id])).rows[0];
    const res = await request(app)
      .post(`/api/student/complaints/${food.id}/reopen`)
      .set(bearer(tokens.student))
      .field('reason', 'The rice was undercooked again today.')
      .attach('images', makePng(10, 10), { filename: 'rice.png', contentType: 'image/png' });
    assert.equal(res.status, 200);
    const c = res.body.data;
    assert.equal(c.id, food.id);
    assert.equal(c.ticketId, before.ticket_id);
    assert.equal(c.status, 'reopened');
    assert.equal(c.reopenCount, 1);
    assert.equal(new Date(c.createdAt).getTime(), before.created_at.getTime(), 'original submission date kept');
    assert.equal(c.reopens.length, 1);
    assert.equal(c.reopens[0].reason, 'The rice was undercooked again today.');
    assert.equal(new Date(c.reopens[0].previousResolvedAt).getTime(), before.resolved_at.getTime());
    assert.equal(c.images.reopen.length, 1);
    assert.ok((await notificationTypes('supFood')).includes('complaint.reopened'));

    const again = await api.post('student', `/api/student/complaints/${food.id}/reopen`, { reason: 'Clicked twice by mistake' });
    assert.equal(again.status, 409, 'cannot reopen an open complaint again');
    const { rows } = await pool.query('SELECT count(*) AS total FROM complaints WHERE ticket_id = $1', [before.ticket_id]);
    assert.equal(rows[0].total, 1, 'no new complaint row');
  });

  it('supports a second cycle, and refuses after the reopen window', async () => {
    await api.post('supFood', `/api/manage/complaints/${food.id}/assign`, { staffId: await staffId('STF-K01') });
    await api.post('cook', `/api/staff/complaints/${food.id}/accept`);
    await api.post('cook', `/api/staff/complaints/${food.id}/start`);
    await request(app).post(`/api/staff/complaints/${food.id}/complete`).set(bearer(tokens.cook)).field('note', 'Fixed again');
    await api.post('supFood', `/api/manage/complaints/${food.id}/approve`, {});
    const second = await api.post('student', `/api/student/complaints/${food.id}/reopen`, { reason: 'Still a problem at dinner.' });
    assert.equal(second.body.data.reopenCount, 2);
    assert.deepEqual(second.body.data.reopens.map((r) => r.reopenNumber).sort(), [1, 2]);

    // Resolve once more, then pretend the fix was long ago.
    await api.post('supFood', `/api/manage/complaints/${food.id}/assign`, { staffId: await staffId('STF-K01') });
    await api.post('cook', `/api/staff/complaints/${food.id}/accept`);
    await api.post('cook', `/api/staff/complaints/${food.id}/start`);
    await request(app).post(`/api/staff/complaints/${food.id}/complete`).set(bearer(tokens.cook)).field('note', 'Done');
    await api.post('supFood', `/api/manage/complaints/${food.id}/approve`, {});
    await pool.query("UPDATE complaints SET resolved_at = now() - interval '60 days' WHERE id = $1", [food.id]);
    const late = await api.post('student', `/api/student/complaints/${food.id}/reopen`, { reason: 'Problem came back' });
    assert.equal(late.status, 409);
    assert.equal(late.body.error.code, 'REOPEN_WINDOW_PASSED');
  });

  it('history rows are append-only', async () => {
    await assert.rejects(pool.query('UPDATE complaint_status_history SET note = $1 WHERE complaint_id = $2', ['x', food.id]));
    await assert.rejects(pool.query('DELETE FROM complaint_reopens WHERE complaint_id = $1', [food.id]));
  });
});

describe('Complaint limit monitoring', () => {
  it('alerts admins and the warden when a student exceeds the limit, without blocking', async () => {
    await api.put('admin', '/api/admin/settings', { complaintLimits: { monthlyLimit: 3 } });
    clearSettingsCache();
    const { category, problem } = pick('Plumbing', 'Tap not working');
    const res = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'low' });
    assert.equal(res.status, 201, 'never blocked automatically');
    assert.ok((await notificationTypes('admin')).includes('student.complaint_limit_exceeded'));
    assert.ok((await notificationTypes('wardenNgh')).includes('student.complaint_limit_exceeded'));
    assert.ok(!(await notificationTypes('wardenAbh')).includes('student.complaint_limit_exceeded'));

    const list = await api.get('admin', '/api/admin/complaint-limits?period=monthly');
    const row = list.body.data.items.find((item) => item.student.registerNumber === '22CSE1001');
    assert.equal(row.status, 'exceeded');
    assert.equal(row.limit, 3);
    assert.equal(list.body.data.summary.exceeded, 1);
    assert.equal((await api.get('wardenAbh', '/api/manage/complaint-limits')).body.data.items.length, 0, 'scoped to hostel');
    const csv = await api.get('admin', '/api/admin/complaint-limits?format=csv');
    assert.match(csv.headers['content-type'], /text\/csv/);
    assert.match(csv.text, /Priya Sharma/);
  });

  it('restriction needs an enabled policy, a reason and an admin; emergencies stay allowed', async () => {
    const id = await studentId('22CSE1001');
    const off = await api.post('admin', `/api/admin/complaint-limits/students/${id}/restrict`, { reason: 'Repeated duplicate complaints' });
    assert.equal(off.status, 409);
    assert.equal(off.body.error.code, 'ENFORCEMENT_DISABLED');
    assert.equal((await api.post('wardenNgh', `/api/admin/complaint-limits/students/${id}/restrict`, { reason: 'x'.repeat(10) })).status, 403);

    await api.put('admin', '/api/admin/settings', { complaintLimits: { enforcementEnabled: true } });
    clearSettingsCache();
    const on = await api.post('admin', `/api/admin/complaint-limits/students/${id}/restrict`, { reason: 'Repeated duplicate complaints' });
    assert.equal(on.status, 200);
    const options = await api.get('student', '/api/student/complaint-options');
    assert.deepEqual(options.body.data.restriction, { restricted: true, reason: 'Repeated duplicate complaints' }, 'the form is told before submitting');

    const { category, problem } = pick('Plumbing', 'Water leakage');
    const blocked = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'low' });
    assert.equal(blocked.body.error.code, 'COMPLAINTS_RESTRICTED');
    const emergency = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'emergency' });
    assert.equal(emergency.status, 201);

    await api.post('admin', `/api/admin/complaint-limits/students/${id}/unrestrict`, { reason: 'Reviewed with the student' });
    assert.equal((await api.get('student', '/api/student/complaint-options')).body.data.restriction.restricted, false);
    const { rows } = await pool.query("SELECT action FROM admin_audit_logs WHERE action LIKE 'student.complaints_%' ORDER BY id");
    assert.deepEqual(rows.map((r) => r.action), ['student.complaints_restricted', 'student.complaints_unrestricted']);
  });
});

describe('Student account lifecycle', () => {
  it('deactivation revokes sessions immediately but keeps the records', async () => {
    const student = await loginAs(app, '21ITE1007');
    const id = await studentId('21ITE1007');
    const res = await api.post('admin', `/api/admin/students/${id}/deactivate`, { reason: 'Graduated in 2026', academicStatus: 'graduated' });
    assert.equal(res.status, 200);
    assert.equal((await request(app).get('/api/student/dashboard').set(bearer(student))).status, 401);
    const login = await request(app).post('/api/auth/login').send({ identifier: '21ITE1007', password: 'Demo@12345' });
    assert.equal(login.status, 403);
    assert.match(login.body.error.message, /deactivated/);
    const detail = (await api.get('admin', `/api/admin/students/${id}`)).body.data;
    assert.equal(detail.accountStatus, 'deactivated');
    assert.equal(detail.academicStatus, 'graduated');
    assert.ok(detail.lifecycle.history.some((h) => h.action === 'deactivated'));

    const back = await api.post('admin', `/api/admin/students/${id}/reactivate`, { reason: 'Re-admitted for M.Tech' });
    assert.equal(back.status, 200);
    assert.ok(await loginAs(app, '21ITE1007'));
  });

  it('bulk deactivation previews first and applies in one step', async () => {
    const preview = await api.post('admin', '/api/admin/students/bulk-deactivation/preview', { graduationBefore: '2026-12-31' });
    assert.equal(preview.status, 200);
    assert.ok(preview.body.data.items.some((s) => s.registerNumber === '21ITE1007'));
    assert.ok(!preview.body.data.items.some((s) => s.registerNumber === '22CSE1001'));
    const ids = preview.body.data.items.filter((s) => s.eligible).map((s) => s.id);
    const noConfirm = await api.post('admin', '/api/admin/students/bulk-deactivation', { studentIds: ids, reason: 'Batch of 2026 graduated' });
    assert.equal(noConfirm.status, 422);
    const done = await api.post('admin', '/api/admin/students/bulk-deactivation', { studentIds: ids, reason: 'Batch of 2026 graduated', confirm: true });
    assert.equal(done.body.data.deactivated, ids.length);
  });

  it('wardens recommend deactivation for their hostel only; the admin decides', async () => {
    const priya = await studentId('22CSE1001');
    assert.equal((await api.post('wardenAbh', `/api/manage/students/${priya}/recommend-deactivation`, { reason: 'Left the hostel' })).status, 404);
    const rec = await api.post('wardenNgh', `/api/manage/students/${priya}/recommend-deactivation`, { reason: 'Vacated the hostel in November' });
    assert.equal(rec.status, 201);
    const requests = await api.get('admin', '/api/admin/deactivation-requests');
    assert.equal(requests.body.data.length, 1);
    const decided = await api.post('admin', `/api/admin/deactivation-requests/${requests.body.data[0].id}/decision`, { decision: 'reject', note: 'Still in residence' });
    assert.equal(decided.status, 200);
    assert.equal((await pool.query('SELECT account_status FROM students WHERE user_id = $1', [priya])).rows[0].account_status, 'active');
  });

  it('the graduation check alerts admins once and never deactivates by default', async () => {
    await pool.query("UPDATE students SET expected_graduation_date = (now() + interval '5 days')::date, graduation_alerted_at = NULL WHERE register_number = '22CSE1001'");
    const first = await runGraduationCheck();
    assert.equal(first.alerted, 1);
    assert.equal(first.autoDeactivated, 0);
    assert.equal((await runGraduationCheck()).alerted, 0, 'alerted once');
    assert.ok((await notificationTypes('admin')).includes('student.graduation_due'));
  });
});

describe('Management users', () => {
  it('admins create wardens with a hostel scope; they sign in with their employee ID and must change the password', async () => {
    const hostelId = (await pool.query("SELECT id FROM hostels WHERE code = 'ABH'")).rows[0].id;
    const missing = await api.post('admin', '/api/admin/users', { role: 'warden', fullName: 'New Warden', email: 'new.warden@example.com', employeeCode: 'WRD-NEW' });
    assert.equal(missing.status, 422);
    const created = await api.post('admin', '/api/admin/users', {
      role: 'warden',
      fullName: 'New Warden',
      email: 'new.warden@example.com',
      employeeCode: 'wrd-new',
      hostelScopes: [{ hostelId }],
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.user.employeeCode, 'WRD-NEW');
    const login = await request(app).post('/api/auth/login').send({ identifier: 'WRD-NEW', password: created.body.data.temporaryPassword });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.user.mustChangePassword, true);
    assert.equal(login.body.data.user.management.hostels[0].hostelCode, 'ABH');
    const blocked = await request(app).get('/api/manage/complaints').set(bearer(login.body.data.accessToken));
    assert.equal(blocked.status, 403);

    const { rows } = await pool.query("SELECT success, reason FROM login_attempts WHERE identifier = 'WRD-NEW' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(rows[0], { success: true, reason: null });
    const attempts = await api.get('admin', '/api/admin/login-attempts?search=WRD-NEW');
    assert.equal(attempts.status, 200);
    assert.ok(!JSON.stringify(attempts.body).includes('password'), 'never exposes passwords');
  });

  it('deactivating a manager signs them out; the last admin cannot be deactivated', async () => {
    const id = (await pool.query("SELECT user_id FROM management_staff WHERE employee_code = 'WRD-NEW'")).rows[0].user_id;
    const res = await api.post('admin', `/api/admin/users/${id}/status`, { isActive: false });
    assert.equal(res.body.data.isActive, false);
    const self = (await pool.query("SELECT id FROM users WHERE email = 'admin1@example.com'")).rows[0].id;
    assert.equal((await api.post('admin', `/api/admin/users/${self}/status`, { isActive: false })).status, 409);
  });
});

describe('Monthly reports', () => {
  it('counts new complaints once and reopen events separately', async () => {
    // Reports read dates in Asia/Kolkata, so "today" must too (UTC lags by 5h30 in the evening).
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const start = `${today.slice(0, 7)}-01`;
    const preview = await api.get('admin', `/api/admin/monthly-reports/preview?from=${start}&to=${today}`);
    assert.equal(preview.status, 200);
    const { summary } = preview.body.data;
    const created = (await pool.query("SELECT count(*) AS total FROM complaints WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'")).rows[0].total;
    assert.equal(summary.newComplaints, created, 'unique tokens, reopened complaints not double counted');
    assert.equal(summary.reopenEvents, 2);
    assert.equal(summary.reopenedComplaints, 1);
    assert.ok(preview.body.data.food.some((row) => row.name === 'Andhra Pradesh'));
    assert.ok(preview.body.data.laundry.some((row) => row.name === 'Clothes damaged'));
    assert.ok(preview.body.data.comparison.metrics.newComplaints);
  });

  it('a scheduled run generates the previous month exactly once, even if run again', async () => {
    const firstOfMonth = new Date(Date.UTC(YEAR, new Date().getUTCMonth(), 1, 3, 0)); // 08:30 IST on the 1st
    const first = await runScheduledReport(firstOfMonth);
    assert.equal(first.status, 'generated');
    assert.ok(first.queued >= 3, 'emailed to every admin');
    const second = await runScheduledReport(firstOfMonth);
    assert.equal(second.status, 'already_generated');
    const { rows } = await pool.query("SELECT count(*) AS total FROM monthly_reports WHERE trigger = 'scheduled'");
    assert.equal(rows[0].total, 1);
    const notDue = await runScheduledReport(new Date(Date.UTC(YEAR, new Date().getUTCMonth(), 1, 0, 0))); // 05:30 IST, before 06:00
    assert.equal(notDue.status, 'not_due');
  });

  it('report emails carry PDF and CSV attachments and are delivered once', async () => {
    await request(app).post('/api/admin/monthly-reports/recipients').set(bearer(tokens.admin)).send({ email: 'principal@example.com', fullName: 'The Principal', designation: 'Principal' });
    const before = testOutbox.length;
    const result = await processReportDeliveries({ limit: 50 });
    assert.ok(result.sent >= 3);
    const email = testOutbox.slice(before)[0];
    assert.match(email.subject, /^Hostel Complaint Report \| /);
    assert.deepEqual(email.attachments.map((a) => a.contentType), ['application/pdf', 'text/csv']);
    assert.equal(email.attachments[0].content.subarray(0, 4).toString(), '%PDF');
    assert.deepEqual(await processReportDeliveries(), { sent: 0, skipped: 0, failed: 0 }, 'not sent twice');
  });

  it('manual generation, download history and re-sending in a new batch', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const generated = await api.post('admin', '/api/admin/monthly-reports', { from: `${today.slice(0, 7)}-01`, to: today });
    assert.equal(generated.status, 201);
    const id = generated.body.data.id;
    const pdf = await api.get('admin', `/api/admin/monthly-reports/${id}/download?format=pdf`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(pdf.headers['content-type'], 'application/pdf');
    assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
    const csv = await api.get('admin', `/api/admin/monthly-reports/${id}/download?format=csv`);
    assert.match(csv.text, /New complaints \(unique tokens\)/);
    const emailed = await api.post('admin', `/api/admin/monthly-reports/${id}/email`);
    assert.equal(emailed.body.data.batch, 1);
    const resent = await api.post('admin', `/api/admin/monthly-reports/${id}/email`);
    assert.equal(resent.body.data.batch, 2);
    const detail = (await api.get('admin', `/api/admin/monthly-reports/${id}`)).body.data;
    assert.deepEqual(detail.downloadHistory.map((d) => d.format).sort(), ['csv', 'pdf']);
    assert.ok(detail.deliveryHistory.some((d) => d.recipient.email === 'principal@example.com'));
    assert.equal((await api.get('wardenNgh', '/api/admin/monthly-reports')).status, 403);
  });
});

describe('Background jobs and email settings', () => {
  it('auto-closes verified complaints after the configured days', async () => {
    const { category, problem } = pick('Laundry', 'Clothes missing');
    const created = (await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'emergency' })).body.data;
    await pool.query("UPDATE complaints SET status = 'verified', resolved_at = now() - interval '5 days', verified_at = now() - interval '3 days' WHERE id = $1", [created.id]);
    assert.ok((await autoCloseComplaints()) >= 1);
    const row = (await pool.query('SELECT status, closed_at FROM complaints WHERE id = $1', [created.id])).rows[0];
    assert.equal(row.status, 'closed');
    assert.ok(row.closed_at);
    const history = await pool.query("SELECT actor_role, event FROM complaint_status_history WHERE complaint_id = $1 AND to_status = 'closed'", [created.id]);
    assert.deepEqual(history.rows[0], { actor_role: 'system', event: 'auto_closed' });
  });

  it('turning off submission emails still records in-app notifications', async () => {
    await api.put('admin', '/api/admin/settings', { emailEvents: { submitted: false } });
    clearSettingsCache();
    const { category, problem } = pick('Electrical', 'Socket not working');
    const res = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'emergency' });
    const queued = await pool.query(
      `SELECT count(*) AS total FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.complaint_id = $1`,
      [res.body.data.id],
    );
    assert.equal(queued.rows[0].total, 0);
    const inApp = await pool.query("SELECT count(*) AS total FROM notifications WHERE complaint_id = $1 AND type = 'complaint.emergency'", [res.body.data.id]);
    assert.ok(inApp.rows[0].total >= 3);
  });

  it('admins can see and retry the email outbox', async () => {
    const { rows } = await pool.query("UPDATE notification_deliveries SET status = 'failed', last_error = 'SMTP timeout' WHERE id = (SELECT min(id) FROM notification_deliveries) RETURNING id");
    const list = await api.get('admin', '/api/admin/email-deliveries?status=failed');
    assert.equal(list.body.data.items[0].id, rows[0].id);
    assert.equal(list.body.data.items[0].lastError, 'SMTP timeout');
    const retried = await api.post('admin', `/api/admin/email-deliveries/${rows[0].id}/retry`);
    assert.equal(retried.body.data.status, 'pending');
  });
});

describe('Edge cases from the test plan', () => {
  it('an empty reporting period produces zeros and still exports PDF and CSV', async () => {
    const preview = await api.get('admin', '/api/admin/monthly-reports/preview?from=2020-01-01&to=2020-01-31');
    assert.equal(preview.status, 200);
    const { summary } = preview.body.data;
    assert.equal(summary.newComplaints, 0);
    assert.equal(summary.resolved, 0);
    assert.equal(summary.reopenEvents, 0);
    assert.equal(summary.resolutionRate, null, 'no workload → no rate, not 0% or NaN');
    const generated = await api.post('admin', '/api/admin/monthly-reports', { from: '2020-01-01', to: '2020-01-31' });
    assert.equal(generated.status, 201);
    const id = generated.body.data.id;
    const pdf = await api.get('admin', `/api/admin/monthly-reports/${id}/download?format=pdf`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
    const csv = await api.get('admin', `/api/admin/monthly-reports/${id}/download?format=csv`);
    assert.equal(csv.status, 200);
  });

  it('a missing warden does not block the complaint; admins are told who is missing', async () => {
    const wardenId = await userId('SELECT user_id FROM management_staff WHERE employee_code = $1', 'WRD-NGH');
    assert.equal((await api.post('admin', `/api/admin/users/${wardenId}/status`, { isActive: false })).status, 200);
    const { category, problem } = pick('Electrical', catalogue.find((c) => c.name === 'Electrical').problems.find((p) => !p.isOther).title);
    // Priya lives in NGH, whose only warden is now inactive.
    const res = await submit('student', { categoryId: category.id, problemId: problem.id, priority: 'medium', description: 'Socket loose' });
    assert.equal(res.status, 201, 'the complaint is still created');
    const { rows } = await pool.query(
      `SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id
        WHERE n.type = 'system.missing_recipient' AND u.role = 'admin' AND n.complaint_id = $1`,
      [res.body.data.id],
    );
    assert.ok(rows.length >= 1, 'every admin is told that no warden received it');
    assert.match(rows[0].title, /warden/i);
    await api.post('admin', `/api/admin/users/${wardenId}/status`, { isActive: true });
  });
});
