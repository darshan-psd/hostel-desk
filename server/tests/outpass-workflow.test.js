import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { addDaysIso, todayIso } from '../src/utils/time.js';
import { bearer, loginAs } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

/** Dynamic workflows: working day, holiday (Dean skipped), emergency (authorized bypass), and the calendar. */
const app = createApp();
const tokens = {};
const ids = {};
const api = (method) => (who, url, body) => {
  const req = request(app)[method](url).set(bearer(tokens[who]));
  return body === undefined ? req : req.send(body);
};
const get = api('get');
const post = api('post');
const put = api('put');
const patch = api('patch');
const del = api('delete');
const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
const rows = async (sql, params = []) => (await pool.query(sql, params)).rows;

/** A future date on weekday `dow` (0 = Sunday); each call moves a week further, so applications never overlap. */
let week = 1;
function dateOn(dow) {
  week += 1;
  for (let i = week * 7; ; i += 1) {
    const date = addDaysIso(todayIso(), i);
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === dow) return date;
  }
}
function apply(date, fields = {}) {
  const values = {
    typeId: ids.type, reason: 'Family function at home', destination: 'Chennai', exitAt: `${date}T10:00`, returnAt: `${date}T18:00`,
    emergencyContact: '9876543210', declaration: 'true', submit: 'true', ...fields,
  };
  const req = request(app).post('/api/outpasses').set(bearer(tokens.student));
  for (const [key, value] of Object.entries(values)) if (value !== undefined) req.field(key, String(value));
  return req;
}
async function submitted(date, fields) {
  const res = await apply(date, fields);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}
const decide = (who, id, action, remarks) => patch(who, `/api/${who}/outpasses/${id}/${action}`, remarks === undefined ? {} : { remarks });
const stages = async (id) => Object.fromEntries((await rows('SELECT approver_role, status FROM outpass_approvals WHERE outpass_id = $1', [id])).map((r) => [r.approver_role, r.status]));
const awaited = async (id) => (await rows("SELECT recipient_role FROM outpass_notifications WHERE outpass_id = $1 AND notification_type = 'outpass.awaiting_approval' ORDER BY id", [id])).map((r) => r.recipient_role);
const rule = (body) => post('admin', '/api/admin/calendar', { category: 'OTHER', ...body });

before(async () => {
  await resetTestDatabase();
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await post('admin', '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Warden@2026');
  const logins = { student: '22CSE1001', mentor: 'MEN-CSE', hod: 'HOD-CSE', ad: 'AD-SET', dean: 'DEAN-SET', warden: 'WRD-NGH', wardenAbh: 'WRD-ABH', staff: 'STF-E01' };
  for (const [who, login] of Object.entries(logins)) tokens[who] = await loginAs(app, login);
  ids.type = (await get('student', '/api/outpasses/options')).body.data.types.find((t) => t.code === 'TEMPORARY').id;
  await pool.query('UPDATE outpass_policies SET max_pending_requests = 20, max_advance_days = 365 WHERE is_current');
});
after(closePool);

describe('university calendar', () => {
  it('detects weekdays, the weekly holiday, special working days and holiday overrides', async () => {
    const preview = async (date) => (await get('student', `/api/outpasses/workflow-preview?date=${date}`)).body.data;
    const monday = dateOn(1);
    const sunday = dateOn(0);
    assert.equal((await preview(monday)).dayType, 'WORKING_DAY');
    const sun = await preview(sunday);
    assert.equal(sun.dayType, 'HOLIDAY');
    assert.equal(sun.rule.name, 'Sunday');
    assert.deepEqual(sun.stages.map((s) => [s.key, s.state]), [['MENTOR', 'PENDING'], ['HOD', 'WAITING'], ['AD', 'WAITING'], ['DEAN', 'SKIPPED_BY_POLICY'], ['WARDEN', 'WAITING']]);

    // A special working Sunday overrides the weekly rule; a university holiday overrides a weekday.
    assert.equal((await rule({ name: 'Make-up classes', ruleType: 'DATE_RANGE', startDate: sunday, dayType: 'WORKING_DAY', category: 'SPECIAL_WORKING_DAY' })).status, 201);
    assert.equal((await preview(sunday)).dayType, 'WORKING_DAY');
    const holiday = await rule({ name: 'Pongal', ruleType: 'DATE_RANGE', startDate: addDaysIso(monday, -2), endDate: addDaysIso(monday, 2), dayType: 'HOLIDAY', category: 'UNIVERSITY_HOLIDAY' });
    assert.equal(holiday.status, 201, JSON.stringify(holiday.body));
    assert.equal((await preview(monday)).dayType, 'HOLIDAY');
    // The narrower explicit range wins over the wider one.
    await rule({ name: 'Exam day', ruleType: 'DATE_RANGE', startDate: monday, dayType: 'WORKING_DAY', category: 'SPECIAL_WORKING_DAY' });
    assert.equal((await preview(monday)).rule.name, 'Exam day');

    // A disabled weekly rule no longer applies; a second active rule for a weekday is refused.
    const saturday = dateOn(6);
    const sat = await rule({ name: 'Saturday off', ruleType: 'WEEKLY', weekday: 6, dayType: 'HOLIDAY', category: 'WEEKLY_HOLIDAY' });
    assert.equal((await preview(saturday)).dayType, 'HOLIDAY');
    assert.equal((await rule({ name: 'Saturday again', ruleType: 'WEEKLY', weekday: 6, dayType: 'HOLIDAY' })).status, 422);
    await put('admin', `/api/admin/calendar/${sat.body.data.id}`, { ...sat.body.data, id: undefined, updatedAt: undefined, isActive: false });
    assert.equal((await preview(saturday)).dayType, 'WORKING_DAY');
    assert.equal((await del('admin', `/api/admin/calendar/${sat.body.data.id}`)).status, 200);

    const month = (await get('admin', `/api/admin/calendar/month?month=${sunday.slice(0, 7)}`)).body.data;
    assert.equal(month.find((d) => d.date === sunday).dayType, 'WORKING_DAY');
    assert.ok((await get('admin', '/api/admin/calendar?dayType=HOLIDAY&search=Pongal')).body.data.some((r) => r.name === 'Pongal'));
    assert.equal((await rule({ name: 'Bad', ruleType: 'DATE_RANGE', startDate: monday, endDate: addDaysIso(monday, -1), dayType: 'HOLIDAY' })).status, 422);
    for (const who of ['student', 'warden', 'dean']) assert.equal((await get(who, '/api/admin/calendar')).status, 403, who);
    await pool.query('UPDATE university_calendar SET is_active = FALSE WHERE rule_type = \'DATE_RANGE\'');
  });

  it('keeps the routing of a submitted request when the calendar changes later', async () => {
    const sunday = dateOn(0);
    const o = await submitted(sunday);
    assert.equal(o.dayType, 'HOLIDAY');
    await rule({ name: 'Now a working day', ruleType: 'DATE_RANGE', startDate: sunday, dayType: 'WORKING_DAY' });
    const after_ = (await get('student', `/api/outpasses/${o.id}`)).body.data;
    assert.equal(after_.dayType, 'HOLIDAY');
    assert.equal(after_.workflow, 'HOLIDAY');
    assert.equal((await stages(o.id)).DEAN, 'SKIPPED_BY_POLICY');
    await pool.query('UPDATE university_calendar SET is_active = FALSE WHERE rule_type = \'DATE_RANGE\'');
  });

  it('routes by the departure date, not the submission date, and re-routes a draft when its date changes', async () => {
    const draft = await submitted(dateOn(0), { submit: 'false' });
    assert.equal(draft.status, 'DRAFT');
    const res = await request(app).patch(`/api/outpasses/${draft.id}`).set(bearer(tokens.student))
      .field('typeId', String(ids.type)).field('reason', 'Family function at home').field('destination', 'Chennai')
      .field('exitAt', `${dateOn(2)}T10:00`).field('returnAt', `${dateOn(3)}T18:00`).field('emergencyContact', '9876543210')
      .field('declaration', 'true').field('submit', 'true');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.dayType, 'WORKING_DAY');
    assert.equal(res.body.data.workflowVersion > 0, true);
  });
});

describe('working day', () => {
  it('runs Mentor → HOD → AD → Dean → Warden; nobody skips the Dean', async () => {
    const o = await submitted(dateOn(2));
    assert.equal(o.workflow, 'WORKING_DAY');
    for (const who of ['mentor', 'hod']) assert.equal((await decide(who, o.id, 'approve')).status, 200);
    assert.equal((await decide('warden', o.id, 'approve')).status, 409);
    const ad = await decide('ad', o.id, 'approve');
    assert.equal(ad.body.data.status, 'PENDING_DEAN');
    assert.equal((await decide('warden', o.id, 'approve')).status, 409); // Dean still missing
    assert.equal((await post('student', `/api/outpasses/${o.id}/generate`)).status, 409);
    assert.equal((await decide('dean', o.id, 'approve')).body.data.status, 'PENDING_WARDEN');
    assert.equal((await decide('warden', o.id, 'approve')).body.data.status, 'APPROVED');
    assert.deepEqual(await awaited(o.id), ['mentor', 'hod', 'ad', 'dean', 'warden']);
    assert.equal((await post('student', `/api/outpasses/${o.id}/generate`)).status, 200);
  });

  it('lets the AD reject, which ends the request', async () => {
    const o = await submitted(dateOn(2));
    for (const who of ['mentor', 'hod']) await decide(who, o.id, 'approve');
    assert.equal((await decide('ad', o.id, 'reject', 'x')).status, 422);
    assert.equal((await decide('ad', o.id, 'reject', 'Not a valid reason')).body.data.status, 'REJECTED_BY_AD');
    for (const who of ['dean', 'warden']) assert.notEqual((await decide(who, o.id, 'approve')).status, 200);
  });
});

describe('holiday', () => {
  it('runs Mentor → HOD → AD → Warden with the Dean skipped by policy and never asked', async () => {
    const o = await submitted(dateOn(0));
    assert.equal(o.dayType, 'HOLIDAY');
    assert.equal((await stages(o.id)).DEAN, 'SKIPPED_BY_POLICY');
    for (const who of ['mentor', 'hod']) await decide(who, o.id, 'approve');
    const ad = await decide('ad', o.id, 'approve');
    assert.equal(ad.body.data.status, 'PENDING_WARDEN');
    assert.equal(ad.body.message, 'Approved and forwarded to the Hostel Warden.');
    // The Dean has no task, no notification, and cannot see or act.
    assert.equal((await get('dean', `/api/dean/outpasses/${o.id}`)).status, 404);
    assert.equal((await decide('dean', o.id, 'approve')).status, 409);
    assert.ok(!(await get('dean', '/api/dean/outpasses/pending')).body.data.some((r) => r.id === o.id));
    assert.deepEqual(await awaited(o.id), ['mentor', 'hod', 'ad', 'warden']);
    const w = await decide('warden', o.id, 'approve', 'Room verified');
    assert.equal(w.body.data.status, 'APPROVED');
    assert.equal(w.body.data.timeline.find((t) => t.key === 'dean').state, 'skipped_policy');
    const note = await one("SELECT n.message FROM outpass_notifications x JOIN notifications n ON n.id = x.notification_id WHERE x.outpass_id = $1 AND x.notification_type = 'outpass.approved'", [o.id]);
    assert.equal(note.message, 'Your outpass has been approved by your Mentor, HOD, AD, Hostel Warden. You can now generate and download your official outpass.');
    assert.equal((await post('student', `/api/outpasses/${o.id}/generate`)).status, 200);
  });

  it('does not need a dean assignment on a holiday', async () => {
    await pool.query('UPDATE dean_assignments SET ended_at = now() WHERE ended_at IS NULL');
    try {
      assert.equal((await apply(dateOn(0))).status, 201);
      assert.equal((await apply(dateOn(2))).body.error.code, 'OUTPASS_ASSIGNMENT_MISSING');
    } finally {
      await pool.query('UPDATE dean_assignments SET ended_at = NULL WHERE id = (SELECT max(id) FROM dean_assignments)');
    }
  });
});

describe('emergency', () => {
  it('is high priority, goes to the authorized approvers at once, and needs a reason', async () => {
    assert.equal((await apply(dateOn(2), { requestType: 'EMERGENCY' })).status, 422);
    // The client cannot raise the priority of a normal request.
    const normal = await submitted(dateOn(2), { priority: 'HIGH_PRIORITY', status: 'APPROVED' });
    assert.equal(normal.priority, 'NORMAL');
    assert.equal(normal.status, 'PENDING_MENTOR');

    const o = await submitted(dateOn(2), { requestType: 'EMERGENCY', emergencyReason: 'Father admitted to hospital' });
    assert.equal(o.status, 'PENDING_EMERGENCY_APPROVAL');
    assert.equal(o.priority, 'HIGH_PRIORITY');
    assert.deepEqual(await awaited(o.id), ['mentor', 'ad', 'dean']);
    // First in the mentor's queue, ahead of older normal requests.
    assert.equal((await get('mentor', '/api/mentor/outpasses/pending')).body.data[0].id, o.id);
    assert.ok((await get('mentor', '/api/mentor/outpasses/emergency')).body.data.some((r) => r.id === o.id));
    // The student can contact each authorized approver directly; approvers do not get this list.
    const contacts = (await get('student', `/api/outpasses/${o.id}`)).body.data.emergencyContacts;
    assert.deepEqual(contacts.map((c) => c.label), ['Mentor', 'AD', 'Dean']);
    assert.ok(contacts.every((c) => c.name && c.email));
    assert.deepEqual((await get('mentor', `/api/mentor/outpasses/${o.id}`)).body.data.emergencyContacts, []);
  });

  it('authorized approval bypasses the other stages with the reason recorded, then the warden decides', async () => {
    const o = await submitted(dateOn(2), { requestType: 'EMERGENCY', emergencyReason: 'Father admitted to hospital' });
    assert.equal((await decide('hod', o.id, 'approve', 'Trying to bypass')).status, 409); // HOD is not an emergency approver
    assert.equal((await decide('ad', o.id, 'approve')).status, 422); // remarks are mandatory
    assert.equal((await decide('warden', o.id, 'approve')).status, 409);
    const ad = await decide('ad', o.id, 'approve', 'Verified with the hospital');
    assert.equal(ad.status, 200, JSON.stringify(ad.body));
    assert.equal(ad.body.data.status, 'PENDING_WARDEN');
    assert.deepEqual(await stages(o.id), { MENTOR: 'BYPASSED_WITH_AUTHORIZATION', HOD: 'BYPASSED_WITH_AUTHORIZATION', AD: 'APPROVED', DEAN: 'BYPASSED_WITH_AUTHORIZATION', WARDEN: 'PENDING' });
    const bypass = await one("SELECT bypassed_by, bypass_reason, action_at FROM outpass_approvals WHERE outpass_id = $1 AND approver_role = 'MENTOR'", [o.id]);
    assert.equal(bypass.bypassed_by, (await one("SELECT user_id FROM management_staff WHERE employee_code = 'AD-SET'")).user_id);
    assert.equal(bypass.bypass_reason, 'Verified with the hospital');
    assert.ok(bypass.action_at);
    assert.ok(await one("SELECT 1 FROM outpass_audit_logs WHERE outpass_id = $1 AND action = 'emergency.authorized'", [o.id]));
    assert.equal((await decide('mentor', o.id, 'approve', 'Late approval')).status, 409);
    assert.equal((await post('student', `/api/outpasses/${o.id}/generate`)).status, 409);
    const w = await decide('warden', o.id, 'approve');
    assert.equal(w.body.data.status, 'APPROVED');
    assert.equal(w.body.data.timeline.find((t) => t.key === 'mentor').state, 'bypassed');
    const g = await post('student', `/api/outpasses/${o.id}/generate`);
    assert.equal(g.status, 200);
    // Bypassed stages are never shown as approved.
    const note = await one("SELECT n.message FROM outpass_notifications x JOIN notifications n ON n.id = x.notification_id WHERE x.outpass_id = $1 AND x.notification_type = 'outpass.approved'", [o.id]);
    assert.match(note.message, /by your AD, Hostel Warden\./);
  });

  it('can be rejected by an authorized approver, and follows the configured approvers', async () => {
    const o = await submitted(dateOn(2), { requestType: 'EMERGENCY', emergencyReason: 'Father admitted to hospital' });
    assert.equal((await decide('dean', o.id, 'reject', 'Please apply normally')).body.data.status, 'REJECTED_BY_DEAN');
    assert.equal((await decide('mentor', o.id, 'approve', 'Too late')).status, 409);

    assert.equal((await patch('admin', '/api/admin/outpass-policy', { emergencyApproverRoles: ['dean'] })).status, 200);
    assert.equal((await patch('admin', '/api/admin/outpass-policy', { emergencyApproverRoles: ['warden'] })).status, 422);
    const p = await submitted(dateOn(2), { requestType: 'EMERGENCY', emergencyReason: 'Father admitted to hospital' });
    assert.deepEqual(await awaited(p.id), ['dean']);
    assert.equal((await decide('mentor', p.id, 'approve', 'Not allowed now')).status, 409);
    await patch('admin', '/api/admin/outpass-policy', { emergencyApproverRoles: ['mentor', 'ad', 'dean'] });
  });
});

describe('access', () => {
  it('keeps every portal to its own records', async () => {
    const o = await submitted(dateOn(2));
    assert.equal((await patch('student', `/api/mentor/outpasses/${o.id}/approve`, {})).status, 403);
    for (const who of ['ad', 'dean', 'warden', 'wardenAbh']) assert.equal((await get(who, `/api/${who.replace(/Abh$/, '')}/outpasses/${o.id}`)).status, 404, who);
    for (const who of ['mentor', 'hod']) await decide(who, o.id, 'approve');
    assert.equal((await get('ad', `/api/ad/outpasses/${o.id}`)).status, 200);
    assert.equal((await get('staff', '/api/ad/dashboard')).status, 403);
    const board = (await get('ad', '/api/ad/dashboard')).body.data;
    assert.ok(board.summary.pending >= 1);
    for (const key of ['working', 'holiday', 'emergency']) assert.equal(typeof board.summary[key], 'number', key);
    // Approval history cannot be rewritten in the database either.
    await assert.rejects(pool.query("UPDATE outpass_approvals SET status = 'PENDING' WHERE outpass_id = $1 AND approver_role = 'MENTOR'", [o.id]), /cannot be changed/);
    await assert.rejects(pool.query("UPDATE outpass_requests SET priority = 'HIGH_PRIORITY', request_type = 'EMERGENCY' WHERE id = $1", [o.id]), /cannot be edited/);
  });
});
