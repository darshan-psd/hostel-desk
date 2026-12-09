import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import * as XLSX from 'xlsx';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { testOutbox } from '../src/integrations/email/index.js';
import { processEmailDeliveries } from '../src/jobs/emailDeliveryWorker.js';
import { expireOutpasses } from '../src/modules/outpass/outpass.approvals.js';
import { completedPeriod, nextRun, queueScheduledReports, sendScheduledReports } from '../src/modules/outpass/outpass.reports.js';
import { addDaysIso, todayIso } from '../src/utils/time.js';
import { bearer, countStoredFiles, loginAs, makePng } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

/** DSU GatePass: Student → Mentor → HOD → Dean → Hostel Warden → document. */
const app = createApp();
const tokens = {};
const ids = {};
const call = (method) => (who, url, body) => {
  const req = request(app)[method](url).set(bearer(tokens[who]));
  return body === undefined ? req : req.send(body);
};
const api = { get: call('get'), post: call('post'), patch: call('patch'), del: call('delete') };
const pdf = (who, url) => api.get(who, url).buffer(true).parse((res, done) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
});
const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
const day = (offset) => addDaysIso(todayIso(), offset);

let slot = 1; // every application gets its own dates, so they never overlap by accident
function apply(who, fields = {}, files = []) {
  slot += 2;
  const values = {
    typeId: ids.types.TEMPORARY, reason: 'Family function at home', destination: 'Chennai', exitAt: `${day(slot)}T16:00`, returnAt: `${day(slot + 1)}T18:00`,
    emergencyContact: '9876543210', declaration: 'true', submit: 'true', ...fields,
  };
  const req = request(app).post('/api/outpasses').set(bearer(tokens[who]));
  for (const [key, value] of Object.entries(values)) if (value !== undefined) req.field(key, String(value));
  for (const f of files) req.attach('attachments', f.buffer, { filename: f.name, contentType: f.type });
  return req;
}
async function submitted(who = 'student', fields) {
  const res = await apply(who, fields);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id;
}
const approve = (who, id, remarks) => api.patch(who, `/api/${who.replace(/(It|Abh)$/, '')}/outpasses/${id}/approve`, { remarks });
const reject = (who, id, remarks = 'Exams are scheduled on these days') => api.patch(who, `/api/${who.replace(/(It|Abh)$/, '')}/outpasses/${id}/reject`, { remarks });
async function approvedOutpass() {
  const id = await submitted();
  for (const who of ['mentor', 'hod', 'ad', 'dean', 'warden']) assert.equal((await approve(who, id)).status, 200, who);
  return id;
}
const statusOf = async (id) => (await one('SELECT status FROM outpass_requests WHERE id = $1', [id])).status;

before(async () => {
  await resetTestDatabase();
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post('admin', '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });
  tokens.admin = await loginAs(app, 'admin1@example.com', 'Warden@2026');
  const logins = { student: '22CSE1001', studentIt: '21ITE1007', mentor: 'MEN-CSE', mentorIt: 'MEN-IT', hod: 'HOD-CSE', hodIt: 'HOD-IT', ad: 'AD-SET', dean: 'DEAN-SET', warden: 'WRD-NGH', wardenAbh: 'WRD-ABH', estate: 'EST-01', staff: 'STF-E01' };
  for (const [who, login] of Object.entries(logins)) tokens[who] = await loginAs(app, login);
  const { body } = await api.get('student', '/api/outpasses/options');
  ids.types = Object.fromEntries(body.data.types.map((t) => [t.code, t.id]));
  ids.options = body.data;
  for (const { user_id: id, employee_code: code } of (await pool.query('SELECT user_id, employee_code FROM management_staff')).rows) ids[code] = id;
  await pool.query('UPDATE outpass_policies SET max_pending_requests = 20, max_advance_days = 365 WHERE is_current');
  // Every date is a working day unless a test adds calendar rules.
  await pool.query('UPDATE university_calendar SET is_active = FALSE');
});
after(closePool);

describe('application', () => {
  it('fills in the student and all four authorities', () => {
    const { profile, authorities, problems } = ids.options;
    assert.equal(profile.registerNumber, '22CSE1001');
    assert.equal(profile.room, '101');
    assert.deepEqual(authorities, { mentor: 'Dr. N. Kavitha', hod: 'Dr. B. Ramesh', ad: 'Dr. K. Meenakshi', dean: 'Dr. V. Subramanian', warden: 'S. Lakshmi' });
    assert.deepEqual(problems, []);
  });

  it('goes to the mentor first, with a number, a snapshot and a notification', async () => {
    const res = await apply('student');
    assert.equal(res.status, 201);
    const o = res.body.data;
    assert.match(o.outpassNumber, /^DSU-OP-\d{4}-\d{6}$/);
    assert.equal(o.status, 'PENDING_MENTOR');
    assert.deepEqual(o.approvals.map((a) => [a.role, a.status]), [['MENTOR', 'PENDING'], ['HOD', 'WAITING'], ['AD', 'WAITING'], ['DEAN', 'WAITING'], ['WARDEN', 'WAITING']]);
    const queue = await api.get('mentor', '/api/mentor/outpasses/pending');
    assert.ok(queue.body.data.some((row) => row.id === o.id));
    for (const [who, url] of [['hod', '/api/hod/outpasses'], ['dean', '/api/dean/outpasses'], ['warden', '/api/warden/outpasses']]) {
      assert.ok(!(await api.get(who, url)).body.data.some((row) => row.id === o.id), `${who} must not see it yet`);
      assert.equal((await api.get(who, `${url}/${o.id}`)).status, 404);
    }
    const note = await one("SELECT * FROM notifications WHERE user_id = $1 AND type = 'outpass.awaiting_approval' ORDER BY id DESC LIMIT 1", [ids['MEN-CSE']]);
    assert.equal(note.link, `/mentor/outpasses/${o.id}`);
  });

  it('ignores approvers sent by the student', async () => {
    const id = await submitted('student', { mentorId: ids['MEN-IT'], deanId: ids['HOD-IT'] });
    const row = await one('SELECT mentor_id, dean_id FROM outpass_requests WHERE id = $1', [id]);
    assert.deepEqual(row, { mentor_id: ids['MEN-CSE'], dean_id: ids['DEAN-SET'] });
  });

  it('checks dates, declaration, emergency contact and overlaps', async () => {
    const field = async (fields, name) => {
      const res = await apply('student', fields);
      assert.equal(res.status, 422, JSON.stringify(res.body));
      assert.ok(res.body.error.details.fields[name], `${name}: ${JSON.stringify(res.body.error)}`);
    };
    await field({ exitAt: `${day(-1)}T10:00` }, 'exitAt');
    await field({ exitAt: `${day(5)}T10:00`, returnAt: `${day(4)}T10:00` }, 'returnAt');
    await field({ exitAt: `${day(5)}T25:00` }, 'exitAt');
    await field({ returnAt: `${day(300)}T10:00` }, 'returnAt');
    await field({ declaration: undefined }, 'declaration');
    await field({ typeId: ids.types.HOME_LEAVE, emergencyContact: '' }, 'emergencyContact');
    const id = await submitted();
    const first = (await api.get('student', `/api/outpasses/${id}`)).body.data;
    const again = await apply('student', { exitAt: first.exitAt.slice(0, 10) + 'T17:00', returnAt: first.returnAt.slice(0, 10) + 'T17:00' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'OUTPASS_OVERLAP');
  });

  it('stores real PDF and image attachments only, and cleans up after a failure', async () => {
    const files = await countStoredFiles();
    const fake = await apply('student', {}, [{ buffer: Buffer.from('<script>alert(1)</script>'), name: 'x.pdf', type: 'application/pdf' }]);
    assert.equal(fake.status, 422);
    const past = await apply('student', { exitAt: `${day(-1)}T10:00` }, [{ buffer: makePng(), name: 'a.png', type: 'image/png' }]);
    assert.equal(past.status, 422);
    assert.equal(await countStoredFiles(), files);
    const ok = await apply('student', {}, [{ buffer: makePng(), name: 'letter.png', type: 'image/png' }]);
    assert.equal(ok.status, 201);
    const { id, attachments } = ok.body.data;
    const url = `/api/outpasses/${id}/attachments/${attachments[0].id}`;
    assert.equal((await api.get('student', url)).status, 200);
    assert.equal((await api.get('mentor', url)).status, 200);
    for (const who of ['studentIt', 'mentorIt', 'hod', 'warden']) assert.equal((await api.get(who, url)).status, 404, who);
    assert.equal((await request(app).get(url)).status, 401);
    // Once the application reaches the warden, the warden reviews the documents too; other wardens still can't.
    for (const who of ['mentor', 'hod', 'ad', 'dean']) assert.equal((await approve(who, id)).status, 200, who);
    const seen = await api.get('warden', `/api/warden/outpasses/${id}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.data.attachments.length, 1);
    assert.equal((await api.get('warden', url)).status, 200);
    assert.equal((await api.get('wardenAbh', url)).status, 404);
  });

  it('keeps drafts private, editable and deletable; a submitted application is neither', async () => {
    const draft = (await apply('student', { submit: 'false', declaration: 'false' })).body.data;
    assert.equal(draft.status, 'DRAFT');
    assert.equal((await api.get('admin', `/api/admin/outpasses/${draft.id}`)).status, 404);
    const edit = await request(app).patch(`/api/outpasses/${draft.id}`).set(bearer(tokens.student)).field('typeId', ids.types.OTHER).field('reason', 'Changed reason')
      .field('destination', 'Trichy').field('exitAt', `${day(slot)}T16:00`).field('returnAt', `${day(slot + 1)}T16:00`).field('submit', 'true').field('declaration', 'true');
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    assert.equal(edit.body.data.status, 'PENDING_MENTOR');
    assert.equal((await api.del('student', `/api/outpasses/${draft.id}`)).status, 409);
    await assert.rejects(pool.query("UPDATE outpass_requests SET destination = 'Elsewhere' WHERE id = $1", [draft.id]), /cannot be edited/);
    const other = (await apply('student', { submit: 'false' })).body.data;
    assert.equal((await api.del('studentIt', `/api/outpasses/${other.id}`)).status, 404);
    assert.equal((await api.del('student', `/api/outpasses/${other.id}`)).status, 200);
  });
});

describe('approval workflow', () => {
  it('runs Mentor → HOD → Dean → Warden, notifies every stage and lets the student generate', async () => {
    const id = await submitted();
    const m = await approve('mentor', id, 'Parents informed');
    assert.equal(m.status, 200, JSON.stringify(m.body));
    assert.equal(m.body.data.status, 'PENDING_HOD');
    const h = await approve('hod', id);
    assert.equal(h.body.data.status, 'PENDING_AD');
    const ad = await approve('ad', id);
    assert.equal(ad.body.data.status, 'PENDING_DEAN');
    assert.equal(ad.body.message, 'Approved and forwarded to the Dean.');
    assert.equal(h.body.data.approvals[0].remarks, 'Parents informed');
    assert.equal((await api.post('student', `/api/outpasses/${id}/generate`)).body.error.message, 'Awaiting final approval (Pending Dean approval).');
    assert.equal((await api.get('student', `/api/outpasses/${id}/download`)).status, 409);
    const d = await approve('dean', id);
    assert.equal(d.body.data.status, 'PENDING_WARDEN');
    assert.equal(d.body.message, 'Approved and forwarded to the Hostel Warden.');
    assert.equal((await api.post('student', `/api/outpasses/${id}/generate`)).body.error.code, 'OUTPASS_NOT_APPROVED');
    const w = await approve('warden', id, 'Room verified');
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal(w.body.data.status, 'APPROVED');
    assert.equal(w.body.message, 'Outpass approved. The student has been notified and can now generate the official outpass.');
    assert.equal((await approve('warden', id)).status, 409); // a second click changes nothing

    const notes = (await pool.query('SELECT n.type, n.message, x.recipient_id, x.recipient_role FROM outpass_notifications x JOIN notifications n ON n.id = x.notification_id WHERE x.outpass_id = $1 ORDER BY x.id', [id])).rows;
    assert.deepEqual(notes.filter((n) => n.type === 'outpass.awaiting_approval').map((n) => n.recipient_role), ['mentor', 'hod', 'ad', 'dean', 'warden']);
    assert.equal(notes.filter((n) => n.type === 'outpass.progress').length, 4);
    assert.equal(notes.find((n) => n.type === 'outpass.approved').message, 'Your outpass has been approved by your Mentor, HOD, AD, Dean, Hostel Warden. You can now generate and download your official outpass.');
    assert.equal(notes.filter((n) => n.type === 'outpass.approved').length, 1);
    assert.equal((await one("SELECT count(*) FROM outpass_audit_logs WHERE outpass_id = $1 AND action = 'warden.approved'", [id])).count, 1);

    const g = await api.post('student', `/api/outpasses/${id}/generate`);
    assert.equal(g.status, 200, JSON.stringify(g.body));
    const file = await pdf('student', `/api/outpasses/${id}/download`);
    assert.equal(file.body.subarray(0, 5).toString(), '%PDF-');
    assert.equal(file.headers['content-disposition'], `attachment; filename="DSU_Outpass_22CSE1001_${g.body.data.outpassNumber}.pdf"`);
    assert.deepEqual(g.body.data.timeline.map((t) => [t.key, t.state]), [['submitted', 'done'], ['mentor', 'done'], ['hod', 'done'], ['ad', 'done'], ['dean', 'done'], ['warden', 'done'], ['document', 'done']]);
    assert.equal(g.body.data.timeline.find((t) => t.key === 'warden').remarks, 'Room verified');
  });

  it('refuses a stage whose turn has not come', async () => {
    const id = await submitted();
    for (const who of ['hod', 'dean']) {
      const res = await approve(who, id);
      assert.equal(res.status, 409, who);
      assert.equal(res.body.error.code, 'INVALID_TRANSITION');
    }
    await approve('mentor', id);
    assert.equal((await approve('dean', id)).status, 409);
    assert.equal(await statusOf(id), 'PENDING_HOD');
    await assert.rejects(pool.query("UPDATE outpass_requests SET status = 'APPROVED', current_approval_level = NULL, final_approved_at = now(), final_approved_by = dean_id WHERE id = $1", [id]), /cannot change|missing an earlier approval/);
  });

  it('stops at a rejection, which needs a reason', async () => {
    for (const [stage, chain] of [['mentor', []], ['hod', ['mentor']], ['ad', ['mentor', 'hod']], ['dean', ['mentor', 'hod', 'ad']], ['warden', ['mentor', 'hod', 'ad', 'dean']]]) {
      const id = await submitted();
      for (const who of chain) await approve(who, id);
      assert.equal((await reject(stage, id, '')).status, 422);
      const res = await reject(stage, id);
      assert.equal(res.body.data.status, `REJECTED_BY_${stage.toUpperCase()}`);
      for (const who of ['mentor', 'hod', 'ad', 'dean', 'warden']) assert.notEqual((await approve(who, id)).status, 200);
      assert.equal((await api.post('student', `/api/outpasses/${id}/generate`)).status, 409);
      const seen = (await api.get('student', `/api/outpasses/${id}`)).body.data;
      assert.ok(seen.approvals.some((a) => a.remarks === 'Exams are scheduled on these days'));
      assert.equal((await one("SELECT count(*) FROM outpass_notifications WHERE outpass_id = $1 AND notification_type = 'outpass.rejected' AND recipient_role = 'student'", [id])).count, 1);
      assert.equal(await statusOf(id), `REJECTED_BY_${stage.toUpperCase()}`);
    }
  });

  it('lets one of several simultaneous decisions win', async () => {
    const id = await submitted();
    const results = await Promise.all([approve('mentor', id), approve('mentor', id), reject('mentor', id), approve('mentor', id)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
    assert.equal((await one("SELECT count(*) FROM outpass_audit_logs WHERE outpass_id = $1 AND action LIKE 'mentor.%'", [id])).count, 1);
  });

  it('only lets the assigned approver of the right role act', async () => {
    const id = await submitted();
    assert.equal((await approve('mentorIt', id)).status, 404);
    for (const who of ['student', 'warden', 'admin', 'estate', 'staff', 'hod']) {
      assert.equal((await api.patch(who, `/api/mentor/outpasses/${id}/approve`, {})).status, 403, who);
    }
    await approve('mentor', id);
    assert.equal((await approve('hodIt', id)).status, 404);
    await approve('hod', id);
    assert.equal((await approve('dean', id)).status, 409); // the AD has not approved yet
    await approve('ad', id);
    for (const who of ['warden', 'mentor', 'hod', 'admin']) assert.equal((await api.patch(who, `/api/dean/outpasses/${id}/approve`, {})).status, 403, who);
    // The warden cannot skip the dean; the administrator has no approval route at all.
    assert.equal((await approve('warden', id)).status, 409); // the Dean has not approved yet
    for (const action of ['approve', 'reject', 'forward']) assert.equal((await api.patch('admin', `/api/admin/outpasses/${id}/${action}`, { remarks: 'Trying anyway' })).status, 404);
    for (const who of ['student', 'mentor', 'dean', 'admin']) assert.equal((await api.patch(who, `/api/warden/outpasses/${id}/approve`, {})).status, 403, who);
    assert.equal(await statusOf(id), 'PENDING_DEAN');
    await approve('dean', id);
    assert.equal((await approve('dean', id)).status, 409);
    assert.equal(await statusOf(id), 'PENDING_WARDEN');
  });

  it('refuses a dean who lost the assignment until an administrator reassigns', async () => {
    const id = await submitted();
    await approve('mentor', id);
    await approve('hod', id);
    await approve('ad', id);
    const other = await api.post('admin', '/api/admin/users', { role: 'dean', fullName: 'Second Dean', email: 'dean2@example.com', employeeCode: 'DEAN-2', password: 'Demo@12345' });
    assert.equal(other.status, 201, JSON.stringify(other.body));
    const deanId = other.body.data.user.id;
    const school = await one("SELECT id FROM schools WHERE code = 'SET'");
    const change = await api.post('admin', '/api/admin/dean-assignments', { facultyId: deanId, schoolId: school.id, transferPending: false });
    assert.equal(change.status, 201, JSON.stringify(change.body));
    const denied = await approve('dean', id);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'ASSIGNMENT_ENDED');
    const board = (await api.get('admin', '/api/admin/outpasses/dashboard')).body.data;
    assert.ok(board.blocked.some((b) => b.id === id));
    assert.equal((await api.post('admin', `/api/admin/outpasses/${id}/reassign`, { role: 'dean', facultyId: ids['HOD-CSE'], reason: 'Wrong role' })).status, 422);
    assert.equal((await api.post('admin', `/api/admin/outpasses/${id}/reassign`, { role: 'mentor', facultyId: ids['MEN-IT'], reason: 'Already decided' })).status, 409);
    assert.equal((await api.post('admin', `/api/admin/outpasses/${id}/reassign`, { role: 'dean', facultyId: ids['DEAN-SET'], reason: 'Keeps this one' })).status, 200);
    assert.equal((await approve('dean', id)).status, 200);
    // Back to the original dean, taking undecided applications along.
    const waiting = await submitted();
    const back = await api.post('admin', '/api/admin/dean-assignments', { facultyId: ids['DEAN-SET'], schoolId: school.id });
    assert.ok(back.body.data.transferred >= 1);
    assert.equal((await one('SELECT dean_id FROM outpass_requests WHERE id = $1', [waiting])).dean_id, ids['DEAN-SET']);
    assert.equal((await one('SELECT count(*) FROM dean_assignments WHERE ended_at IS NOT NULL')).count, 2);
  });

  it('keeps approval history unchangeable', async () => {
    const id = await approvedOutpass();
    await assert.rejects(pool.query("UPDATE outpass_approvals SET remarks = 'edited' WHERE outpass_id = $1", [id]), /cannot be changed/);
    await assert.rejects(pool.query('DELETE FROM outpass_approvals WHERE outpass_id = $1', [id]), /cannot be changed/);
    await assert.rejects(pool.query('DELETE FROM outpass_audit_logs WHERE outpass_id = $1', [id]));
  });

  it('cancels while pending and informs the current approver', async () => {
    const id = await submitted();
    assert.equal((await api.patch('studentIt', `/api/outpasses/${id}/cancel`, {})).status, 404);
    assert.equal((await api.patch('student', `/api/outpasses/${id}/cancel`, { reason: 'Plans changed' })).body.data.status, 'CANCELLED');
    assert.equal((await approve('mentor', id)).status, 409);
    assert.ok(await one("SELECT 1 FROM outpass_notifications WHERE outpass_id = $1 AND notification_type = 'outpass.cancelled' AND recipient_id = $2", [id, ids['MEN-CSE']]));
    const done = await approvedOutpass();
    assert.equal((await api.patch('student', `/api/outpasses/${done}/cancel`, {})).status, 409);
  });
});

describe('missing assignments', () => {
  for (const [role, code] of [['mentor', 'MEN-CSE'], ['hod', 'HOD-CSE'], ['ad', 'AD-SET'], ['dean', 'DEAN-SET']]) {
    it(`blocks submission without a ${role} and alerts the administrator once`, async () => {
      await pool.query("DELETE FROM notifications WHERE type = 'outpass.missing_assignment'");
      const { data: rows } = (await api.get('admin', `/api/admin/${role}-assignments?facultyId=${ids[code]}`)).body;
      assert.equal((await api.del('admin', `/api/admin/${role}-assignments/${rows[0].id}`)).status, 200);
      for (let i = 0; i < 2; i += 1) {
        const res = await apply('student');
        assert.equal(res.status, 409);
        assert.equal(res.body.error.code, 'OUTPASS_ASSIGNMENT_MISSING');
        assert.ok(res.body.error.details.problems.some((p) => p.key === role));
      }
      const admins = (await one('SELECT count(*) FROM admins a JOIN users u ON u.id = a.user_id WHERE u.is_active')).count;
      assert.equal((await one("SELECT count(*) FROM notifications WHERE type = 'outpass.missing_assignment'")).count, admins);
      const { departmentId, academicYear, section, schoolId } = rows[0];
      assert.equal((await api.post('admin', `/api/admin/${role}-assignments`, { facultyId: ids[code], departmentId, academicYear, section, schoolId })).status, 201);
      await submitted();
    });
  }

  it('blocks submission when no active warden covers the room, and reports an inactive approver', async () => {
    await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [ids['WRD-NGH']]);
    const res = await apply('student');
    assert.equal(res.status, 409);
    assert.ok(res.body.error.details.problems.some((p) => p.key === 'warden'));
    await pool.query('UPDATE users SET is_active = TRUE WHERE id = $1', [ids['WRD-NGH']]);
    await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [ids['HOD-CSE']]);
    assert.match((await apply('student')).body.error.message, /Dr\. B\. Ramesh.*no longer has an active account/);
    await pool.query('UPDATE users SET is_active = TRUE WHERE id = $1', [ids['HOD-CSE']]);
  });

  it('prefers a student-level mentor, then the section, then the year', async () => {
    const mentorNow = async () => (await api.get('student', '/api/outpasses/options')).body.data.authorities.mentor;
    const made = await api.post('admin', '/api/admin/mentor-assignments', { facultyId: ids['MEN-IT'], registerNumber: '22cse1001' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(await mentorNow(), 'T. Arul');
    const { data } = (await api.get('admin', '/api/admin/mentor-assignments?search=22CSE1001')).body;
    assert.equal((await api.del('admin', `/api/admin/mentor-assignments/${data[0].id}`)).status, 200);
    assert.equal(await mentorNow(), 'Dr. N. Kavitha');
    assert.equal((await api.post('admin', '/api/admin/mentor-assignments', { facultyId: ids['MEN-IT'], registerNumber: 'NOBODY1' })).status, 422);
  });
});

describe('warden portal', () => {
  it('receives only Dean-approved applications of the own hostel and sees the full history', async () => {
    const id = await submitted();
    for (const who of ['mentor', 'hod', 'ad']) await approve(who, id, `${who} checked`);
    assert.equal((await api.get('warden', `/api/warden/outpasses/${id}`)).status, 404);
    assert.equal((await approve('warden', id)).status, 409); // not at the warden yet
    await approve('dean', id, 'dean checked');
    const seen = (await api.get('warden', `/api/warden/outpasses/${id}`)).body.data;
    assert.equal(seen.status, 'PENDING_WARDEN');
    assert.equal(seen.can.decide, true);
    assert.deepEqual(seen.approvals.slice(0, 4).map((a) => a.remarks), ['mentor checked', 'hod checked', 'ad checked', 'dean checked']);
    assert.equal(seen.student.room, '101');
    assert.ok((await api.get('warden', '/api/warden/outpasses/pending')).body.data.some((row) => row.id === id));
    // Another hostel's warden can neither see nor decide it.
    assert.equal((await api.get('wardenAbh', `/api/warden/outpasses/${id}`)).status, 404);
    assert.equal((await approve('wardenAbh', id)).status, 404);
    assert.equal((await reject('wardenAbh', id)).status, 404);
    const note = await one("SELECT link FROM notifications WHERE user_id = $1 AND type = 'outpass.awaiting_approval' ORDER BY id DESC LIMIT 1", [ids['WRD-NGH']]);
    assert.equal(note.link, `/warden/outpasses/${id}`);
    const board = (await api.get('warden', '/api/warden/dashboard')).body.data;
    for (const [value, url] of [[board.summary.pending, 'view=pending'], [board.summary.approved, 'view=approved'], [board.summary.rejected, 'view=rejected'], [board.validNow, 'view=valid'], [board.upcoming, 'view=upcoming']]) {
      assert.equal((await api.get('warden', `/api/warden/outpasses?${url}`)).body.meta.total, value, url);
    }
    assert.ok(board.summary.pending >= 1);
  });

  it('keeps the approval when the email fails, and the email is retried', async () => {
    const id = await approvedOutpass();
    await pool.query(`UPDATE notification_deliveries SET status = 'failed', last_error = 'SMTP down' WHERE notification_id IN (SELECT notification_id FROM outpass_notifications WHERE outpass_id = $1)`, [id]);
    assert.equal(await statusOf(id), 'APPROVED');
    assert.equal((await api.post('student', `/api/outpasses/${id}/generate`)).status, 200);
  });

  it('sends approval emails through the outbox with a portal link', async () => {
    await approvedOutpass();
    testOutbox.length = 0;
    for (let i = 0; i < 20; i += 1) if (!(await processEmailDeliveries({ limit: 50 })).sent) break;
    assert.ok(testOutbox.some((m) => m.to === 'warden.ngh@example.com' && /\/warden\/outpasses\/\d+/.test(m.text)));
    assert.ok(testOutbox.some((m) => m.to === 'priya.sharma@example.com' && /Mentor, HOD, AD, Dean, Hostel Warden/.test(m.text)));
  });

  it('reports an inactive warden to the administrator, who reassigns the stage', async () => {
    const id = await submitted();
    for (const who of ['mentor', 'hod', 'ad']) await approve(who, id);
    await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [ids['WRD-NGH']]);
    try {
      assert.equal((await approve('dean', id)).body.data.status, 'PENDING_WARDEN');
      const board = (await api.get('admin', '/api/admin/outpasses/dashboard')).body.data;
      assert.ok(board.blocked.some((b) => b.id === id && b.level === 'WARDEN'));
      const r = await api.post('admin', `/api/admin/outpasses/${id}/reassign`, { role: 'warden', facultyId: ids['WRD-ABH'], reason: 'Warden on leave' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const w = await approve('wardenAbh', id);
      assert.equal(w.body.data?.status, 'APPROVED', JSON.stringify(w.body));
    } finally {
      await pool.query('UPDATE users SET is_active = TRUE WHERE id = $1', [ids['WRD-NGH']]);
    }
  });

  it('still lets the student generate an outpass approved before the warden stage existed', async () => {
    const id = await submitted();
    for (const who of ['mentor', 'hod', 'ad', 'dean']) await approve(who, id);
    // Recreate a pre-009 record: three approvals, approved by the dean.
    await pool.query('ALTER TABLE outpass_approvals DISABLE TRIGGER outpass_approvals_guard');
    await pool.query('ALTER TABLE outpass_requests DISABLE TRIGGER outpass_requests_guard');
    await pool.query('DELETE FROM outpass_approvals WHERE outpass_id = $1 AND approval_level IN (3, 5)', [id]);
    await pool.query("UPDATE outpass_requests SET status = 'APPROVED', current_approval_level = NULL, final_approved_at = now(), final_approved_by = dean_id WHERE id = $1", [id]);
    await pool.query('ALTER TABLE outpass_requests ENABLE TRIGGER outpass_requests_guard');
    await pool.query('ALTER TABLE outpass_approvals ENABLE TRIGGER outpass_approvals_guard');
    assert.equal((await api.post('student', `/api/outpasses/${id}/generate`)).status, 200);
    const seen = (await api.get('warden', `/api/warden/outpasses/${id}`)).body.data;
    assert.equal(seen.timeline.find((t) => t.key === 'warden').informational, true);
  });
});

describe('document', () => {
  it('is created once, also under parallel requests', async () => {
    const id = await approvedOutpass();
    assert.equal((await api.post('studentIt', `/api/outpasses/${id}/generate`)).status, 404);
    const results = await Promise.all([1, 2, 3].map(() => api.post('student', `/api/outpasses/${id}/generate`)));
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
    assert.equal(new Set(results.map((r) => r.body.data.document.reference)).size, 1);
    assert.equal((await one('SELECT count(*) FROM outpass_documents WHERE outpass_id = $1', [id])).count, 1);
    for (const [who, status] of [['warden', 200], ['admin', 200], ['wardenAbh', 404], ['studentIt', 404], ['mentor', 403], ['staff', 403]]) {
      assert.equal((await api.get(who, `/api/outpasses/${id}/download`)).status, status, who);
    }
  });

  it('is marked as not valid after revocation and expiry', async () => {
    const id = await approvedOutpass();
    await api.post('student', `/api/outpasses/${id}/generate`);
    assert.equal((await api.patch('admin', `/api/admin/outpasses/${id}/revoke`, { reason: 'x' })).status, 422);
    assert.equal((await api.patch('admin', `/api/admin/outpasses/${id}/revoke`, { reason: 'Parents asked for it' })).body.data.status, 'REVOKED');
    assert.match((await pdf('student', `/api/outpasses/${id}/download`)).headers['content-disposition'], /_REVOKED\.pdf/);
    assert.equal((await one("SELECT count(*) FROM outpass_notifications WHERE outpass_id = $1 AND notification_type = 'outpass.revoked'", [id])).count, 2);

    const past = await approvedOutpass();
    await api.post('student', `/api/outpasses/${past}/generate`);
    const late = await approvedOutpass(); // approved, never generated
    await pool.query('ALTER TABLE outpass_requests DISABLE TRIGGER outpass_requests_guard');
    await pool.query("UPDATE outpass_requests SET requested_exit_at = now() - interval '2 days', requested_return_at = now() - interval '1 hour' WHERE id = ANY($1::int[])", [[past, late]]);
    await pool.query('ALTER TABLE outpass_requests ENABLE TRIGGER outpass_requests_guard');
    assert.equal((await api.post('student', `/api/outpasses/${late}/generate`)).body.error.code, 'OUTPASS_EXPIRED');
    assert.match((await pdf('student', `/api/outpasses/${past}/download`)).headers['content-disposition'], /_EXPIRED\.pdf/);
    assert.equal(await expireOutpasses(), 2);
    assert.equal(await statusOf(past), 'EXPIRED');
  });
});

describe('dashboards, students and reports', () => {
  it('opens lists whose totals equal the dashboard figures', async () => {
    for (const who of ['mentor', 'hod', 'ad', 'dean']) {
      const { summary, students } = (await api.get(who, `/api/${who}/dashboard`)).body.data;
      for (const view of ['pending', 'approved', 'rejected', 'forwarded']) {
        assert.equal((await api.get(who, `/api/${who}/outpasses?view=${view}`)).body.meta.total, summary[view], `${who} ${view}`);
      }
      assert.equal((await api.get(who, `/api/${who}/outpasses/students`)).body.meta.total, students);
    }
    const mine = (await api.get('student', '/api/outpasses/dashboard')).body.data.summary;
    assert.equal((await api.get('student', '/api/outpasses/my?view=submitted')).body.meta.total, mine.total);
    const all = (await api.get('admin', '/api/admin/outpasses/dashboard')).body.data.summary;
    assert.equal((await api.get('admin', '/api/admin/outpasses?status=PENDING_MENTOR')).body.meta.total, all.pendingMentor);
    assert.equal((await api.get('admin', '/api/admin/outpasses?wardenStatus=ANY')).body.meta.total, all.wardenNotified);
  });

  it('scopes students, departments and analytics', async () => {
    const names = async (who) => (await api.get(who, `/api/${who.replace(/It$|Abh$/, '')}/outpasses/students`)).body.data.map((s) => s.registerNumber);
    assert.deepEqual(await names('mentor'), ['22CSE1001']);
    assert.deepEqual(await names('hodIt'), ['21ITE1007']);
    assert.deepEqual(await names('warden'), ['22CSE1001']);
    assert.equal((await names('dean')).length, 2);
    assert.equal((await api.get('dean', '/api/dean/departments')).body.data.length, 7);
    const a = (await api.get('admin', '/api/admin/outpasses/analytics')).body.data;
    assert.equal(a.byDepartment.reduce((n, d) => n + d.total, 0), a.summary.total);
    assert.equal(a.statuses.reduce((n, d) => n + d.total, 0), a.summary.total);
    assert.equal((await api.get('mentorIt', '/api/mentor/outpasses/analytics')).body.data.summary.total, 0);
    assert.equal((await api.get('admin', `/api/admin/outpasses/analytics?from=${day(1)}`)).body.data.summary.total, 0);
  });

  it('builds every report in every format for every allowed role', async () => {
    const portal = { admin: '/api/admin', mentor: '/api/mentor', hod: '/api/hod', dean: '/api/dean', warden: '/api/warden' };
    for (const [who, base] of Object.entries(portal)) {
      const types = (await api.get(who, `${base}/outpasses/reports`)).body.data;
      for (const { type } of types) {
        const res = await api.get(who, `${base}/outpasses/reports/${type}`);
        assert.equal(res.status, 200, `${who} ${type} ${JSON.stringify(res.body)}`);
        for (const format of ['csv', 'xlsx', 'pdf']) assert.equal((await pdf(who, `${base}/outpasses/reports/${type}?format=${format}`)).status, 200, `${who} ${type} ${format}`);
      }
    }
    assert.equal((await api.get('warden', '/api/warden/outpasses/reports/dean_approvals')).status, 403);
    assert.equal((await api.get('student', '/api/admin/outpasses/reports/daily')).status, 403);
    assert.ok((await one("SELECT count(*) FROM outpass_audit_logs WHERE action = 'report.exported'")).count > 30);
  });

  it('neutralises formulas in exports and keeps roll numbers as text', async () => {
    await submitted('student', { destination: '=HYPERLINK("http://evil.test","x")' });
    const csv = (await pdf('admin', '/api/admin/outpasses/reports/daily?format=csv')).body.toString();
    assert.match(csv, /"'=HYPERLINK/);
    const wb = XLSX.read((await pdf('admin', '/api/admin/outpasses/reports/daily?format=xlsx')).body);
    assert.deepEqual(wb.SheetNames, ['Summary', 'Records']);
    assert.ok(Object.values(wb.Sheets.Records).every((cell) => !cell?.f));
    assert.equal(wb.Sheets.Records.C2.t, 's');
  });

  it('computes schedule times in IST for the previous completed period', () => {
    const at = new Date('2026-12-07T02:30:00Z'); // Monday 08:00 IST
    const before = new Date(at.getTime() - 1000);
    assert.deepEqual(nextRun({ frequency: 'daily', schedule_config: { hour: 8, minute: 0 } }, before), at);
    assert.deepEqual(nextRun({ frequency: 'weekly', schedule_config: { dayOfWeek: 1, hour: 8, minute: 0 } }, before), at);
    assert.deepEqual(completedPeriod('daily', at), { start: '2026-12-06', end: '2026-12-06' });
    assert.deepEqual(completedPeriod('weekly', at), { start: '2026-11-30', end: '2026-12-06' });
    assert.deepEqual(completedPeriod('yearly', new Date('2027-01-01T02:30:00Z')), { start: '2026-01-01', end: '2026-12-31' });
  });

  it('emails a scheduled report once per period and recipient', async () => {
    const list = (await api.get('admin', '/api/admin/outpasses/report-schedules')).body.data;
    assert.equal(list.schedules.length, 4);
    assert.ok(list.schedules.every((s) => !s.enabled));
    const { id } = list.schedules.find((s) => s.frequency === 'daily');
    const url = `/api/admin/outpasses/report-schedules/${id}`;
    assert.equal((await api.patch('admin', url, { enabled: true })).status, 422);
    assert.equal((await api.patch('admin', url, { recipients: ['stranger@gmail.com'] })).status, 422);
    const ok = await api.patch('admin', url, { recipients: ['dean.set@example.com', 'admin1@example.com'], enabled: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const due = new Date(ok.body.data.nextRunAt);
    assert.equal(await queueScheduledReports(due), 2);
    await pool.query('UPDATE outpass_report_schedules SET next_run_at = $2 WHERE id = $1', [id, due]);
    assert.equal(await queueScheduledReports(due), 0); // the same period again
    testOutbox.length = 0;
    assert.deepEqual(await sendScheduledReports(), { sent: 2, skipped: 0, failed: 0 });
    assert.deepEqual(await sendScheduledReports(), { sent: 0, skipped: 0, failed: 0 });
    assert.equal(testOutbox.length, 2);
    assert.match(testOutbox[0].attachments[0].filename, /^DSU_Outpass_daily_.*\.pdf$/);
  });
});

describe('administration', () => {
  it('versions the policy, manages types and schools, and records every change', async () => {
    const p = await api.patch('admin', '/api/admin/outpass-policy', { maxPendingRequests: 1 });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal((await one('SELECT count(*) FROM outpass_policies')).count, 2);
    assert.equal((await apply('student')).body.error.code, 'TOO_MANY_PENDING');
    const t = await api.post('admin', '/api/admin/outpass-types', { code: 'SPORTS', name: 'Sports Outpass', requiresAttachment: true });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    assert.equal((await api.patch('admin', `/api/admin/outpass-types/${t.body.data.id}`, { isActive: false })).body.data.isActive, false);
    assert.equal((await apply('studentIt', { typeId: t.body.data.id })).status, 422);
    const s = await api.post('admin', '/api/admin/schools', { name: 'School of Sciences', code: 'SOS' });
    assert.equal(s.status, 201);
    assert.equal((await api.post('admin', '/api/admin/schools', { name: 'school of sciences', code: 'X' })).status, 422);
    assert.equal((await api.del('admin', `/api/admin/schools/${s.body.data.id}`)).status, 200);
    const actions = (await api.get('admin', '/api/admin/outpasses/audit-logs')).body.meta.actions;
    for (const action of ['outpass.submitted', 'mentor.approved', 'hod.approved', 'dean.approved', 'dean.rejected', 'warden.approved', 'warden.rejected', 'document.generated', 'document.downloaded',
      'outpass.cancelled', 'outpass.revoked', 'outpass.reassigned', 'dean_assignment.changed', 'report.exported', 'outpass_policy.updated']) assert.ok(actions.includes(action), action);
  });

  it('keeps faculty out of the complaint console and everyone else out of administration', async () => {
    for (const who of ['mentor', 'hod', 'ad', 'dean']) {
      for (const url of ['/api/manage/dashboard', '/api/manage/complaints', '/api/reports/dashboard', '/api/admin/outpasses', '/api/student/dashboard', '/api/staff/dashboard']) {
        assert.equal((await api.get(who, url)).status, 403, `${who} ${url}`);
      }
      assert.equal((await api.get(who, '/api/auth/me')).status, 200);
    }
    for (const who of ['student', 'warden', 'estate', 'staff']) assert.equal((await api.get(who, '/api/admin/outpass-policy')).status, 403);
  });
});
