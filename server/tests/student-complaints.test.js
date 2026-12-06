import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { signFileUrl } from '../src/utils/signedUrl.js';
import { bearer, countStoredFiles, loginAs, makePng } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
const YEAR = new Date().getFullYear();

let student; // Priya — NGH / A / 101
let catalogue;
const problem = (categoryName, title) => {
  const category = catalogue.find((c) => c.name === categoryName);
  return { categoryId: category.id, problemId: category.problems.find((p) => p.title === title).id };
};

function submit(token, fields, files = []) {
  const req = request(app).post('/api/student/complaints').set(bearer(token));
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) req.field(key, String(value));
  }
  for (const file of files) req.attach('images', file.buffer, { filename: file.name, contentType: file.type });
  return req;
}

before(async () => {
  await resetTestDatabase();
  student = await loginAs(app, '22CSE1001');
  catalogue = (await request(app).get('/api/student/complaint-options').set(bearer(student))).body.data.categories;
});
after(closePool);

describe('GET /api/student/complaint-options', () => {
  it('lists active categories with their problems, "Other Problem" last', async () => {
    assert.equal(catalogue.length, 10, 'six original categories + Civil Maintenance, Food, Laundry, Safety & Security');
    const electrical = catalogue.find((c) => c.name === 'Electrical');
    assert.equal(electrical.icon, 'zap');
    assert.deepEqual(electrical.problems.at(-1), { id: electrical.problems.at(-1).id, title: 'Other Problem', isOther: true });
    assert.ok(electrical.problems.some((p) => p.title === 'Fan not working'));
  });

  it('hides deactivated problems and categories from new complaints', async () => {
    await pool.query("UPDATE predefined_problems SET is_active = false WHERE title = 'Switch damaged'");
    await pool.query("UPDATE complaint_categories SET is_active = false WHERE name = 'Furniture'");
    const res = await request(app).get('/api/student/complaint-options').set(bearer(student));
    const names = res.body.data.categories.map((c) => c.name);
    assert.ok(!names.includes('Furniture'));
    const electrical = res.body.data.categories.find((c) => c.name === 'Electrical');
    assert.ok(!electrical.problems.some((p) => p.title === 'Switch damaged'));
    assert.deepEqual(res.body.data.uploads, { maxImages: 5, maxSizeMb: 1, allowedTypes: ['image/jpeg', 'image/png', 'image/webp'] });
  });
});

describe('POST /api/student/complaints', () => {
  it('creates a ticket with room and student taken from the account', async () => {
    const res = await submit(student, {
      ...problem('Electrical', 'Fan not working'),
      description: 'Fan makes a grinding noise and stops after a minute.',
      priority: 'medium',
      roomId: 999, // ignored — the room always comes from the account
    });
    assert.equal(res.status, 201);
    const complaint = res.body.data;
    assert.equal(complaint.ticketId, `HHD-${YEAR}-000001`);
    assert.equal(complaint.status, 'submitted');
    assert.equal(complaint.priority, 'medium');
    assert.equal(complaint.title, 'Fan not working');
    assert.equal(complaint.category.name, 'Electrical');
    assert.equal(complaint.location.roomNumber, '101');
    assert.equal(complaint.location.hostel.code, 'NGH');
    assert.deepEqual(complaint.images, { complaint: [], completion: [], reopen: [] });

    const history = await pool.query(
      'SELECT from_status, to_status, actor_role, event FROM complaint_status_history WHERE complaint_id = $1 ORDER BY id',
      [complaint.id],
    );
    assert.deepEqual(history.rows, [
      { from_status: null, to_status: 'submitted', actor_role: 'student', event: 'submitted' },
      { from_status: 'submitted', to_status: 'submitted', actor_role: 'system', event: 'supervisor_assigned' },
    ]);
    assert.equal(complaint.department.name, 'Electrical', 'routed to the category’s department');
    assert.equal(complaint.supervisor.fullName, 'P. Senthil', 'and to the department’s default supervisor');

    const due = await pool.query("SELECT round(extract(epoch FROM due_at - created_at) / 3600) AS hours FROM complaints WHERE id = $1", [complaint.id]);
    assert.equal(due.rows[0].hours, 72, 'medium priority SLA');
  });

  it('issues sequential ticket ids and notifies the student and every admin', async () => {
    const res = await submit(student, { ...problem('Plumbing', 'Water leakage'), priority: 'emergency' });
    assert.equal(res.body.data.ticketId, `HHD-${YEAR}-000002`);

    const { rows } = await pool.query(
      `SELECT u.role, n.type, n.title FROM notifications n JOIN users u ON u.id = n.user_id
        WHERE n.complaint_id = $1 ORDER BY u.role, n.id`,
      [res.body.data.id],
    );
    const admins = rows.filter((row) => row.role === 'admin');
    const students = rows.filter((row) => row.role === 'student');
    assert.equal(admins.length, 3);
    assert.ok(admins.every((row) => row.type === 'complaint.emergency' && row.title.startsWith('Emergency:')));
    assert.equal(students.length, 1);
    assert.equal(students[0].type, 'complaint.submitted');
  });

  it('requires a typed description for "Other Problem" and stores it', async () => {
    const other = problem('Electrical', 'Other Problem');
    const missing = await submit(student, { ...other, priority: 'low' });
    assert.equal(missing.status, 422);
    assert.ok(missing.body.error.details.fields.customProblem);

    const ok = await submit(student, { ...other, customProblem: 'Ceiling light flickers', priority: 'low' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.title, 'Ceiling light flickers');
    assert.equal(ok.body.data.problem.title, 'Other Problem');
  });

  it('rejects problems from another category, inactive categories and missing fields', async () => {
    const mixed = await submit(student, {
      categoryId: problem('Electrical', 'Fan not working').categoryId,
      problemId: problem('Plumbing', 'Water leakage').problemId,
      priority: 'low',
    });
    assert.equal(mixed.status, 422);
    assert.ok(mixed.body.error.details.fields.problemId);

    const furniture = catalogue.find((c) => c.name === 'Furniture'); // deactivated above
    const inactive = await submit(student, { categoryId: furniture.id, problemId: furniture.problems[0].id, priority: 'low' });
    assert.equal(inactive.status, 422);
    assert.ok(inactive.body.error.details.fields.categoryId);

    const empty = await submit(student, {});
    assert.equal(empty.status, 422);
    const fields = Object.keys(empty.body.error.details.fields);
    assert.ok(['categoryId', 'problemId', 'priority'].every((field) => fields.includes(field)));
  });

  it('stores photos privately and serves them only through signed, expiring links', async () => {
    const png = makePng(32, 32);
    const res = await submit(student, { ...problem('Cleaning', 'Room not cleaned'), priority: 'low' }, [
      { buffer: png, name: 'room.png', type: 'image/png' },
      { buffer: makePng(8, 8, [10, 200, 90]), name: 'corner.png', type: 'image/png' },
    ]);
    assert.equal(res.status, 201);
    const images = res.body.data.images.complaint;
    assert.equal(images.length, 2);
    assert.equal(images[0].mimeType, 'image/png');
    assert.match(images[0].url, /^\/api\/files\/complaint-images\/\d+\?exp=\d+&sig=/);

    const file = await request(app).get(images[0].url).buffer(true);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'image/png');
    assert.equal(file.headers['x-content-type-options'], 'nosniff');
    assert.ok(Buffer.compare(file.body, png) === 0, 'bytes are returned unchanged');

    const tampered = await request(app).get(images[0].url.replace(/sig=.{4}/, 'sig=AAAA'));
    assert.equal(tampered.status, 403);
    const otherImage = await request(app).get(images[0].url.replace(`/${images[0].id}?`, `/${images[1].id}?`));
    assert.equal(otherImage.status, 403, 'a signature only unlocks its own file');
    const expired = await request(app).get(signFileUrl('complaint-images', images[0].id, -1));
    assert.equal(expired.status, 403);
    assert.equal(expired.body.error.code, 'LINK_EXPIRED');

    const { rows } = await pool.query('SELECT storage_key FROM complaint_images WHERE complaint_id = $1', [res.body.data.id]);
    assert.ok(rows.every((row) => /^complaints\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/.test(row.storage_key)), 'random server-side names');
  });

  it('rejects disguised, oversized and too many files without leaving anything on disk', async () => {
    const before = await countStoredFiles();
    const base = { ...problem('Cleaning', 'Garbage not collected'), priority: 'low' };

    const disguised = await submit(student, base, [{ buffer: Buffer.from('<?php echo "hi"; ?>'.padEnd(64, ' ')), name: 'x.png', type: 'image/png' }]);
    assert.equal(disguised.status, 422);
    assert.match(disguised.body.error.details.fields.images, /not a valid JPG, PNG or WebP/);

    const wrongType = await submit(student, base, [{ buffer: Buffer.from('%PDF-1.7'), name: 'doc.pdf', type: 'application/pdf' }]);
    assert.equal(wrongType.status, 422);

    const big = Buffer.concat([makePng(), Buffer.alloc(1.2 * 1024 * 1024)]);
    const oversized = await submit(student, base, [{ buffer: big, name: 'big.png', type: 'image/png' }]);
    assert.equal(oversized.status, 422);
    assert.match(oversized.body.error.details.fields.images, /1 MB or smaller/);

    const six = Array.from({ length: 6 }, (_, i) => ({ buffer: makePng(4, 4), name: `p${i}.png`, type: 'image/png' }));
    const tooMany = await submit(student, base, six);
    assert.equal(tooMany.status, 422);
    assert.match(tooMany.body.error.details.fields.images, /up to 5 photos/);

    assert.equal(await countStoredFiles(), before);
    const { rows } = await pool.query("SELECT count(*) AS total FROM complaints WHERE problem_title = 'Garbage not collected'");
    assert.equal(rows[0].total, 0);
  });

  it('requires a linked room', async () => {
    await pool.query("UPDATE room_assignments SET vacated_at = now() WHERE student_id = (SELECT user_id FROM students WHERE register_number = '22CSE1001')");
    const res = await submit(student, { ...problem('Electrical', 'Fan not working'), priority: 'low' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'NO_ROOM');
    await pool.query("UPDATE room_assignments SET vacated_at = NULL WHERE student_id = (SELECT user_id FROM students WHERE register_number = '22CSE1001')");
  });

  it('keeps the original category and problem names after the catalogue changes', async () => {
    const { rows } = await pool.query(`SELECT id FROM complaints WHERE ticket_id = 'HHD-${YEAR}-000001'`);
    await pool.query("UPDATE predefined_problems SET title = 'Ceiling fan fault' WHERE title = 'Fan not working'");
    const res = await request(app).get(`/api/student/complaints/${rows[0].id}`).set(bearer(student));
    assert.equal(res.body.data.title, 'Fan not working');
  });
});

describe('Access control', () => {
  it('students only see their own complaints', async () => {
    // Register a second student directly for the test.
    const { rows } = await pool.query("SELECT id FROM complaints WHERE ticket_id = $1", [`HHD-${YEAR}-000001`]);
    await pool.query(`INSERT INTO users (role, full_name, email, password_hash)
                      SELECT 'student', 'Rahul Nair', 'rahul.nair@example.com', password_hash FROM users WHERE email = 'priya.sharma@example.com'`);
    await pool.query(`INSERT INTO students (user_id, register_number, department, academic_year)
                      SELECT id, '22ECE1002', 'Electronics and Communication Engineering', 3 FROM users WHERE email = 'rahul.nair@example.com'`);
    const other = await loginAs(app, '22ECE1002');

    const res = await request(app).get(`/api/student/complaints/${rows[0].id}`).set(bearer(other));
    assert.equal(res.status, 404);
    const dashboard = await request(app).get('/api/student/dashboard').set(bearer(other));
    assert.equal(dashboard.body.data.counts.total, 0);
  });

  it('staff and admins cannot use the student complaint API', async () => {
    const staff = await loginAs(app, 'STF-E01');
    const res = await submit(staff, { ...problem('Electrical', 'Fan not working'), priority: 'low' });
    assert.equal(res.status, 403);
  });
});

describe('GET /api/student/dashboard', () => {
  it('summarises the student’s complaints by status group, newest first', async () => {
    await pool.query("UPDATE complaints SET status = 'in_progress' WHERE ticket_id = $1", [`HHD-${YEAR}-000002`]);
    await pool.query("UPDATE complaints SET status = 'resolved' WHERE ticket_id = $1", [`HHD-${YEAR}-000003`]);
    const res = await request(app).get('/api/student/dashboard').set(bearer(student));
    assert.equal(res.status, 200);
    const { counts, recent } = res.body.data;
    assert.equal(counts.total, 4);
    assert.equal(counts.pending, 2);
    assert.equal(counts.inProgress, 1);
    assert.equal(counts.resolved, 1);
    assert.equal(counts.byStatus.submitted, 2);
    assert.equal(recent.length, 4);
    assert.equal(recent[0].ticketId, `HHD-${YEAR}-000004`);
  });
});
