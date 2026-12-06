import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { checkOverdueComplaints } from '../src/jobs/overdueMonitor.js';
import { bearer, loginAs, makePng } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();

let student;
let admin;
let electrician;
let plumber;
let supervisor;
let complaintId;

const api = {
  get: (token, url) => request(app).get(url).set(bearer(token)),
  post: (token, url, body = {}) => request(app).post(url).set(bearer(token)).send(body),
};

async function notificationTypes(token) {
  const res = await api.get(token, '/api/notifications?pageSize=100');
  return res.body.data.items.map((item) => item.type);
}

async function auditActions() {
  const { rows } = await pool.query('SELECT action FROM admin_audit_logs ORDER BY id');
  return rows.map((row) => row.action);
}

async function status(id = complaintId) {
  const { rows } = await pool.query('SELECT status FROM complaints WHERE id = $1', [id]);
  return rows[0].status;
}

before(async () => {
  await resetTestDatabase();
  student = await loginAs(app, '22CSE1001');
  electrician = await loginAs(app, 'STF-E01');
  plumber = await loginAs(app, 'STF-P01');
  supervisor = await loginAs(app, 'SUP-MNT');
  admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await api.post(admin, '/api/auth/change-password', { currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });

  const options = (await api.get(student, '/api/student/complaint-options')).body.data.categories;
  const electrical = options.find((category) => category.name === 'Electrical');
  const fan = electrical.problems.find((problem) => problem.title === 'Fan not working');
  const res = await request(app)
    .post('/api/student/complaints')
    .set(bearer(student))
    .field('categoryId', String(electrical.id))
    .field('problemId', String(fan.id))
    .field('priority', 'high')
    .field('description', 'Fan stops after a minute.');
  complaintId = res.body.data.id;
});
after(closePool);

describe('Complaint lifecycle', () => {
  it('a new high-priority complaint alerts every admin and appears in the admin queue', async () => {
    assert.ok((await notificationTypes(admin)).includes('complaint.high_priority'));
    const queue = await api.get(admin, '/api/admin/complaints?group=awaitingAssignment&search=22cse1001&priority=high');
    assert.equal(queue.status, 200);
    assert.equal(queue.body.data.length, 1);
    assert.equal(queue.body.data[0].id, complaintId);
    assert.equal(queue.body.meta.total, 1);

    const detail = await api.get(admin, `/api/admin/complaints/${complaintId}`);
    assert.deepEqual(detail.body.data.actions.sort(), ['assign', 'cancel', 'escalate', 'forward', 'priority', 'reject', 'remark', 'review'].sort());
    assert.equal(detail.body.data.student.email, 'priya.sharma@example.com', 'admins see contact details');
  });

  it('enforces the workflow and role boundaries', async () => {
    const early = await api.post(admin, `/api/admin/complaints/${complaintId}/approve`);
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'INVALID_TRANSITION');

    assert.equal((await api.post(electrician, `/api/staff/complaints/${complaintId}/accept`)).status, 404, 'not assigned yet');
    assert.equal((await api.post(student, `/api/admin/complaints/${complaintId}/review`)).status, 403);
    assert.equal((await api.get(electrician, `/api/admin/complaints/${complaintId}`)).status, 403);
  });

  it('admin reviews and assigns; student and staff are notified; actions are audited', async () => {
    const reviewed = await api.post(admin, `/api/admin/complaints/${complaintId}/review`, { note: 'Checked with the warden.' });
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.body.data.status, 'reviewed');

    const staffId = (await pool.query("SELECT user_id FROM maintenance_staff WHERE staff_code = 'STF-E01'")).rows[0].user_id;
    const assigned = await api.post(admin, `/api/admin/complaints/${complaintId}/assign`, { staffId, note: 'Bring a spare capacitor.' });
    assert.equal(assigned.status, 200);
    assert.equal(assigned.body.data.status, 'assigned');
    assert.equal(assigned.body.data.assignment.staff.fullName, 'Ravi Kumar');

    const again = await api.post(admin, `/api/admin/complaints/${complaintId}/assign`, { staffId });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_ASSIGNED');

    const studentTypes = await notificationTypes(student);
    assert.ok(studentTypes.includes('complaint.reviewed') && studentTypes.includes('complaint.assigned'));
    assert.ok((await notificationTypes(electrician)).includes('complaint.assigned_to_you'));
    const actions = await auditActions();
    assert.ok(actions.includes('complaint.reviewed') && actions.includes('complaint.assigned'));
  });

  it('other staff cannot see the complaint', async () => {
    assert.equal((await api.get(plumber, `/api/staff/complaints/${complaintId}`)).status, 404);
    const list = await api.get(plumber, '/api/staff/complaints?view=active');
    assert.equal(list.body.data.length, 0);
    assert.equal((await api.post(plumber, `/api/staff/complaints/${complaintId}/accept`)).status, 404);
  });

  it('admin changes priority (staff notified) and adds remarks with visibility', async () => {
    const res = await api.post(admin, `/api/admin/complaints/${complaintId}/priority`, { priority: 'emergency', note: 'Burning smell reported.' });
    assert.equal(res.body.data.priority, 'emergency');
    assert.ok((await notificationTypes(electrician)).includes('complaint.priority_changed'));

    await api.post(admin, `/api/admin/complaints/${complaintId}/remarks`, { body: 'Electrician arrives by 5 pm.', visibility: 'all', isImportant: true });
    await api.post(admin, `/api/admin/complaints/${complaintId}/remarks`, { body: 'Internal: check wiring contract.', visibility: 'admin_only' });
    assert.ok((await notificationTypes(student)).includes('complaint.important_remark'));

    const studentView = (await api.get(student, `/api/student/complaints/${complaintId}`)).body.data;
    const staffView = (await api.get(electrician, `/api/staff/complaints/${complaintId}`)).body.data;
    assert.ok(studentView.remarks.some((remark) => remark.body === 'Electrician arrives by 5 pm.'));
    assert.ok(!studentView.remarks.some((remark) => remark.body.startsWith('Internal')));
    assert.ok(!staffView.remarks.some((remark) => remark.body.startsWith('Internal')));
    assert.equal(staffView.student.email, undefined, 'staff do not get student contact details');
  });

  it('staff accept, start, upload completion photos and complete → Admin Review (never straight to Resolved)', async () => {
    const assigned = await api.get(electrician, '/api/staff/complaints?view=assigned');
    assert.equal(assigned.body.data[0].id, complaintId);

    assert.equal((await api.post(electrician, `/api/staff/complaints/${complaintId}/start`)).status, 409, 'must accept first');
    const accepted = await api.post(electrician, `/api/staff/complaints/${complaintId}/accept`);
    assert.equal(accepted.body.data.status, 'accepted');
    assert.ok(accepted.body.data.actions.includes('start'));
    const started = await api.post(electrician, `/api/staff/complaints/${complaintId}/start`);
    assert.equal(started.body.data.status, 'in_progress');

    await api.post(electrician, `/api/staff/complaints/${complaintId}/remarks`, { body: 'Capacitor replaced, testing now.' });
    const photo = await request(app)
      .post(`/api/staff/complaints/${complaintId}/photos`)
      .set(bearer(electrician))
      .attach('images', makePng(12, 12), { filename: 'after.png', contentType: 'image/png' });
    assert.equal(photo.status, 200);
    assert.equal(photo.body.data.images.completion.length, 1);

    const done = await request(app)
      .post(`/api/staff/complaints/${complaintId}/complete`)
      .set(bearer(electrician))
      .field('note', 'Fan working at all speeds.');
    assert.equal(done.status, 200);
    assert.equal(done.body.data.status, 'admin_review');
    const last = done.body.data.timeline.slice(-2).map((entry) => [entry.toStatus, entry.actor.role]);
    assert.deepEqual(last, [['completed', 'staff'], ['admin_review', 'system']]);
    // Verification goes to the department's supervisor (Electrical → SUP-MNT), not every admin.
    assert.ok((await notificationTypes(supervisor)).includes('complaint.awaiting_review'));
    assert.ok((await notificationTypes(student)).includes('complaint.completed'));
  });

  it('admin can send work back, then approve it', async () => {
    const rework = await api.post(admin, `/api/admin/complaints/${complaintId}/rework`, { note: 'Regulator still loose.' });
    assert.equal(rework.body.data.status, 'in_progress');
    assert.ok((await notificationTypes(electrician)).includes('complaint.rework'));

    await request(app).post(`/api/staff/complaints/${complaintId}/complete`).set(bearer(electrician)).field('note', 'Regulator fixed.');
    const approved = await api.post(admin, `/api/admin/complaints/${complaintId}/approve`);
    assert.equal(approved.body.data.status, 'resolved');
    assert.ok(approved.body.data.resolvedAt);
    assert.ok((await notificationTypes(student)).includes('complaint.resolved'));
    assert.ok((await notificationTypes(electrician)).includes('complaint.approved'));

    const completed = await api.get(electrician, '/api/staff/complaints?view=completed');
    assert.equal(completed.body.data[0].id, complaintId);
    assert.ok(completed.body.data[0].myCompletedAt);
  });

  it('student rates the service and can reopen with a reason', async () => {
    const detail = (await api.get(student, `/api/student/complaints/${complaintId}`)).body.data;
    assert.deepEqual(detail.actions.sort(), ['confirm', 'feedback', 'reopen']);
    assert.equal(detail.images.completion.length, 1, 'student sees completion photos');

    const badRating = await api.post(student, `/api/student/complaints/${complaintId}/feedback`, { rating: 7 });
    assert.equal(badRating.status, 422);
    const rated = await api.post(student, `/api/student/complaints/${complaintId}/feedback`, { rating: 5, comments: 'Quick and tidy.' });
    assert.equal(rated.body.data.feedback.rating, 5);

    const feedbackList = await api.get(admin, '/api/admin/feedback');
    assert.equal(feedbackList.body.data.summary.count, 1);
    assert.equal(feedbackList.body.data.items[0].staff.name, 'Ravi Kumar');

    const noReason = await api.post(student, `/api/student/complaints/${complaintId}/reopen`, { reason: 'no' });
    assert.equal(noReason.status, 422);
    const reopened = await api.post(student, `/api/student/complaints/${complaintId}/reopen`, { reason: 'Fan stopped again this morning.' });
    assert.equal(reopened.body.data.status, 'reopened');
    assert.equal(reopened.body.data.reopenCount, 1);
    assert.ok((await notificationTypes(admin)).includes('complaint.reopened'));
  });

  it('reassigning moves the work; the previous staff member keeps read-only access to work they completed', async () => {
    const plumberId = (await pool.query("SELECT user_id FROM maintenance_staff WHERE staff_code = 'STF-P01'")).rows[0].user_id;
    const res = await api.post(admin, `/api/admin/complaints/${complaintId}/assign`, { staffId: plumberId });
    assert.equal(res.body.data.assignments.length, 2);
    assert.ok((await notificationTypes(electrician)).includes('complaint.reassigned_away'));

    const oldView = await api.get(electrician, `/api/staff/complaints/${complaintId}`);
    assert.equal(oldView.status, 200);
    assert.deepEqual(oldView.body.data.actions, []);
    assert.equal((await api.post(electrician, `/api/staff/complaints/${complaintId}/accept`)).status, 404);

    assert.equal((await api.get(plumber, '/api/staff/complaints?view=assigned')).body.data[0].id, complaintId);
  });

  it('cancelling ends the assignment and tells everyone', async () => {
    const res = await api.post(admin, `/api/admin/complaints/${complaintId}/cancel`, { reason: 'Room being renovated; fans replaced.' });
    assert.equal(res.body.data.status, 'cancelled');
    assert.ok((await notificationTypes(plumber)).includes('complaint.cancelled'));
    assert.equal((await api.get(plumber, `/api/staff/complaints/${complaintId}`)).status, 404, 'never worked on it');
    assert.equal(await status(), 'cancelled');

    const actions = await auditActions();
    for (const action of ['complaint.priority_changed', 'complaint.remark_added', 'complaint.rework_requested', 'complaint.resolved', 'complaint.reassigned', 'complaint.cancelled']) {
      assert.ok(actions.includes(action), `audit log has ${action}`);
    }
  });
});

describe('Student views', () => {
  it('lists, filters and tracks complaints by ticket', async () => {
    const all = await api.get(student, '/api/student/complaints');
    assert.equal(all.body.meta.total, 1);
    const history = await api.get(student, '/api/student/complaints?group=history');
    assert.equal(history.body.data.length, 1);
    const open = await api.get(student, '/api/student/complaints?group=open');
    assert.equal(open.body.data.length, 0);

    const { ticketId } = all.body.data[0];
    const tracked = await api.get(student, `/api/student/complaints/track?ticket=${ticketId.toLowerCase()}`);
    assert.equal(tracked.body.data.id, complaintId);
    assert.equal((await api.get(student, '/api/student/complaints/track?ticket=HMD-2000-99999')).status, 404);
  });
});

describe('Notifications API', () => {
  it('lists, counts and marks a user’s own notifications only', async () => {
    const list = await api.get(student, '/api/notifications');
    assert.ok(list.body.data.unreadCount > 0);
    const first = list.body.data.items[0];
    assert.match(first.link, /^\/student\/complaints\/\d+$/);

    assert.equal((await api.post(electrician, `/api/notifications/${first.id}/read`)).status, 404, 'cannot touch others');
    assert.equal((await api.post(student, `/api/notifications/${first.id}/read`)).status, 200);
    await api.post(student, '/api/notifications/read-all');
    assert.equal((await api.get(student, '/api/notifications/unread-count')).body.data.unreadCount, 0);
  });
});

describe('Overdue monitor', () => {
  it('alerts admins once when an open complaint passes its target time', async () => {
    const options = (await api.get(student, '/api/student/complaint-options')).body.data.categories;
    const plumbing = options.find((category) => category.name === 'Plumbing');
    const created = await request(app)
      .post('/api/student/complaints')
      .set(bearer(student))
      .field('categoryId', String(plumbing.id))
      .field('problemId', String(plumbing.problems[0].id))
      .field('priority', 'low');
    await pool.query("UPDATE complaints SET due_at = now() - interval '1 hour' WHERE id = $1", [created.body.data.id]);

    assert.equal(await checkOverdueComplaints(), 1);
    assert.equal(await checkOverdueComplaints(), 0, 'only once');
    assert.ok((await notificationTypes(admin)).includes('complaint.overdue'));
    const overdue = await api.get(admin, '/api/admin/complaints?overdue=true');
    assert.equal(overdue.body.data[0].isOverdue, true);
  });
});
