import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { isDeliverableAddress, testOutbox } from '../src/integrations/email/index.js';
import { processEmailDeliveries } from '../src/jobs/emailDeliveryWorker.js';
import { bearer, loginAs } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
let admin;
let complaintId;

const staffId = async (code) => (await pool.query('SELECT user_id FROM maintenance_staff WHERE staff_code = $1', [code])).rows[0].user_id;
const deliveries = async () =>
  (await pool.query(`SELECT d.status, d.destination, n.type FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id ORDER BY d.id`)).rows;

before(async () => {
  await resetTestDatabase();
  admin = await loginAs(app, 'admin1@example.com', 'Admin@12345');
  await request(app).post('/api/auth/change-password').set(bearer(admin)).send({ currentPassword: 'Admin@12345', newPassword: 'Warden@2026' });

  const student = await loginAs(app, '22CSE1001');
  const options = (await request(app).get('/api/student/complaint-options').set(bearer(student))).body.data.categories;
  const electrical = options.find((category) => category.name === 'Electrical');
  const created = await request(app)
    .post('/api/student/complaints')
    .set(bearer(student))
    .field('categoryId', String(electrical.id))
    .field('problemId', String(electrical.problems[0].id))
    .field('priority', 'high')
    .field('description', 'Fan near the window.');
  complaintId = created.body.data.id;
});
after(closePool);

describe('Submission emails', () => {
  it('a new complaint emails the admins, the hostel warden, the estate manager and the routed supervisor', async () => {
    const queued = await deliveries();
    assert.ok(queued.every((row) => row.status === 'pending' && row.type === 'complaint.high_priority'));
    assert.deepEqual(queued.map((row) => row.destination).sort(), [
      'admin1@example.com',
      'admin2@example.com',
      'admin3@example.com',
      'estate.manager@example.com',
      'supervisor.maintenance@example.com',
      'warden.ngh@example.com',
    ]);
    assert.ok(!queued.some((row) => row.destination === 'warden.abh@example.com'), 'the other hostel’s warden is not told');
  });

  it('uses the agreed subject and body format and is sent once', async () => {
    const before = testOutbox.length;
    assert.deepEqual(await processEmailDeliveries(), { sent: 6, skipped: 0, failed: 0 });
    const email = testOutbox.slice(before).find((item) => item.to === 'warden.ngh@example.com');
    assert.match(email.subject, /^New Hostel Complaint \| HHD-\d{4}-\d{6} \| Electrical$/);
    assert.match(email.text, /^Dear Sir\/Madam,\n\nA new hostel complaint has been registered\./);
    assert.match(email.text, /Complaint Token: HHD-\d{4}-\d{6}/);
    assert.match(email.text, /Student Name: Priya Sharma/);
    assert.match(email.text, /Registration Number: 22CSE1001/);
    assert.match(email.text, /Hostel: Nilgiri Girls Hostel/);
    assert.match(email.text, /Block: Block A/);
    assert.match(email.text, /Room Number: 101/);
    assert.match(email.text, /Category: Electrical/);
    assert.match(email.text, /Priority: High/);
    assert.match(email.text, /Submitted On: \d{2} \w{3} \d{4}/);
    assert.match(email.text, /Complaint Description:\nFan near the window\./);
    assert.match(email.text, /Regards,\nHostel Help Desk System$/);
    assert.deepEqual(await processEmailDeliveries(), { sent: 0, skipped: 0, failed: 0 }, 'never sent twice');
  });
});

describe('Assignment emails', () => {
  it('queues an email to the staff member in the same transaction as the assignment', async () => {
    await request(app).post(`/api/admin/complaints/${complaintId}/assign`).set(bearer(admin)).send({ staffId: await staffId('STF-E01'), note: 'Bring a spare capacitor.' });

    const pending = (await deliveries()).filter((row) => row.status === 'pending');
    assert.deepEqual(pending, [{ status: 'pending', destination: 'ravi.kumar@example.com', type: 'complaint.assigned_to_you' }]);
  });

  it('the delivery worker sends it with the complaint details and a link', async () => {
    const before = testOutbox.length;
    assert.deepEqual(await processEmailDeliveries(), { sent: 1, skipped: 0, failed: 0 });
    const email = testOutbox.at(-1);
    assert.equal(testOutbox.length, before + 1);
    assert.equal(email.to, 'ravi.kumar@example.com');
    assert.match(email.subject, /^New complaint assigned: HHD-\d{4}-\d{6} · .+ \(High\)$/);
    assert.match(email.text, /Location:\s+NGH · Block A · Room 101/);
    assert.match(email.text, /Bring a spare capacitor\./);
    assert.match(email.text, /Chief Warden has assigned you/);
    assert.match(email.text, new RegExp(`/staff/complaints/${complaintId}$`));
    assert.match(email.html, /Open complaint/);
    assert.ok((await deliveries()).every((row) => row.status === 'sent'));

    assert.deepEqual(await processEmailDeliveries(), { sent: 0, skipped: 0, failed: 0 }, 'never sent twice');
  });

  it('reassignment emails only the new staff member', async () => {
    await request(app).post(`/api/admin/complaints/${complaintId}/assign`).set(bearer(admin)).send({ staffId: await staffId('STF-P01') });
    const queued = (await deliveries()).filter((row) => row.status === 'pending');
    assert.deepEqual(queued, [{ status: 'pending', destination: 'suresh.babu@example.com', type: 'complaint.reassigned_to_you' }]);
    await processEmailDeliveries();
    assert.equal((await deliveries()).filter((row) => row.status === 'sent').length, 8);
  });
});

describe('isDeliverableAddress', () => {
  it('never sends to reserved example/test domains', () => {
    assert.equal(isDeliverableAddress('ravi.kumar@example.com'), false);
    assert.equal(isDeliverableAddress('someone@mail.example.org'), false);
    assert.equal(isDeliverableAddress('x@college.test'), false);
    assert.equal(isDeliverableAddress('not-an-email'), false);
    assert.equal(isDeliverableAddress('warden@gmail.com'), true);
    assert.equal(isDeliverableAddress('staff@college.edu.in'), true);
  });
});
