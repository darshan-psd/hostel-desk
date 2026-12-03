import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { bearer, hostelQrToken, loginAs, qrToken } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();
let admin;
let staffToken;

const api = {
  get: (url) => request(app).get(url).set(bearer(admin)),
  post: (url, body = {}) => request(app).post(url).set(bearer(admin)).send(body),
  put: (url, body = {}) => request(app).put(url).set(bearer(admin)).send(body),
  patch: (url, body = {}) => request(app).patch(url).set(bearer(admin)).send(body),
  del: (url) => request(app).delete(url).set(bearer(admin)),
};

const lastAudit = async () => (await pool.query('SELECT * FROM admin_audit_logs ORDER BY id DESC LIMIT 1')).rows[0];

before(async () => {
  await resetTestDatabase();
  admin = await loginAs(app, 'admin2@example.com', 'Admin@12345');
  await request(app).post('/api/auth/change-password').set(bearer(admin)).send({ currentPassword: 'Admin@12345', newPassword: 'Deputy@2026' });
  staffToken = await loginAs(app, 'STF-N01');
});
after(closePool);

describe('Admin-only management APIs', () => {
  it('are closed to staff and students', async () => {
    for (const url of ['/api/admin/staff', '/api/admin/hostels', '/api/admin/categories', '/api/admin/reports', '/api/admin/audit-logs', '/api/admin/qr-codes', '/api/admin/qr-codes/hostels']) {
      assert.equal((await request(app).get(url).set(bearer(staffToken))).status, 403, url);
    }
  });
});

describe('Categories & problems', () => {
  let categoryId;

  it('creates a category with an automatic "Other Problem" and rejects duplicates', async () => {
    const res = await api.post('/api/admin/categories', { name: 'Pest Control', icon: 'bug', description: 'Insects and rodents' });
    assert.equal(res.status, 201);
    const created = res.body.data.find((category) => category.name === 'Pest Control');
    categoryId = created.id;
    assert.deepEqual(created.problems.map((p) => [p.title, p.isOther]), [['Other Problem', true]]);
    assert.equal((await lastAudit()).action, 'category.created');

    const duplicate = await api.post('/api/admin/categories', { name: 'pest control' });
    assert.equal(duplicate.status, 422);
    assert.ok(duplicate.body.error.details.fields.name);
  });

  it('adds, edits, reorders and deactivates; inactive items leave the student form', async () => {
    await api.post(`/api/admin/categories/${categoryId}/problems`, { title: 'Cockroaches' });
    await api.post(`/api/admin/categories/${categoryId}/problems`, { title: 'Rats' });
    const catalogue = (await api.get('/api/admin/categories')).body.data;
    const pest = catalogue.find((category) => category.id === categoryId);
    const [cockroaches, rats] = ['Cockroaches', 'Rats'].map((title) => pest.problems.find((p) => p.title === title));

    await api.put(`/api/admin/categories/${categoryId}/problems/order`, { ids: [rats.id, cockroaches.id] });
    const reordered = (await api.get('/api/admin/categories')).body.data.find((category) => category.id === categoryId);
    assert.equal(reordered.problems.filter((p) => !p.isOther)[0].title, 'Rats');

    await api.patch(`/api/admin/categories/${categoryId}`, { description: 'Pests' });
    const kept = (await api.get('/api/admin/categories')).body.data.find((category) => category.id === categoryId);
    assert.equal(kept.icon, 'bug', 'partial update keeps other fields');

    await api.patch(`/api/admin/categories/${categoryId}`, { isActive: false });
    assert.equal((await lastAudit()).action, 'category.deactivated');
    const student = await loginAs(app, '22CSE1001');
    const options = await request(app).get('/api/student/complaint-options').set(bearer(student));
    assert.ok(!options.body.data.categories.some((category) => category.id === categoryId));
  });

  it('deletes unused items but protects ones that complaints reference', async () => {
    assert.equal((await api.del(`/api/admin/categories/${categoryId}`)).status, 200);

    const student = await loginAs(app, '22CSE1001');
    const options = (await request(app).get('/api/student/complaint-options').set(bearer(student))).body.data.categories;
    const wifi = options.find((category) => category.name === 'Wi-Fi / Internet');
    await request(app).post('/api/student/complaints').set(bearer(student))
      .field('categoryId', String(wifi.id)).field('problemId', String(wifi.problems[0].id)).field('priority', 'low');

    const blocked = await api.del(`/api/admin/categories/${wifi.id}`);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'CATEGORY_IN_USE');
    assert.equal((await api.del(`/api/admin/problems/${wifi.problems[0].id}`)).status, 409);
  });
});

describe('Maintenance staff management', () => {
  let staffId;
  let tempPassword;

  it('creates staff with a temporary password they must change', async () => {
    const lookups = (await api.get('/api/admin/complaints/lookups')).body.data;
    const electrical = lookups.categories.find((category) => category.name === 'Electrical');
    const res = await api.post('/api/admin/staff', {
      fullName: 'Anil Das',
      staffCode: 'stf-e02',
      email: 'anil.das@example.com',
      mobile: '9876509999',
      categoryId: electrical.id,
      department: 'Electrical Maintenance',
      availability: 'available',
    });
    assert.equal(res.status, 201);
    staffId = res.body.data.staff.id;
    tempPassword = res.body.data.temporaryPassword;
    assert.equal(res.body.data.staff.staffCode, 'STF-E02');
    assert.equal(res.body.data.staff.mustChangePassword, true);
    assert.match(tempPassword, /^(?=.*[A-Za-z])(?=.*\d).{12}$/);
    assert.equal((await lastAudit()).action, 'staff.created');

    const login = await request(app).post('/api/auth/login').send({ identifier: 'STF-E02', password: tempPassword });
    assert.equal(login.body.data.user.mustChangePassword, true);
    const blocked = await request(app).get('/api/staff/dashboard').set(bearer(login.body.data.accessToken));
    assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  });

  it('rejects a duplicate staff ID with a field error', async () => {
    const res = await api.post('/api/admin/staff', { fullName: 'X Y', staffCode: 'STF-E01', email: 'x.y@example.com', mobile: '9876500011' });
    assert.equal(res.status, 422);
    assert.ok(res.body.error.details.fields.staffCode);
  });

  it('records only the fields that changed', async () => {
    const current = (await api.get(`/api/admin/staff/${staffId}`)).body.data;
    await api.put(`/api/admin/staff/${staffId}`, {
      fullName: current.fullName,
      staffCode: current.staffCode,
      email: current.email,
      mobile: current.mobile,
      categoryId: current.category.id,
      department: current.department,
      availability: 'on_leave',
    });
    const entry = await lastAudit();
    assert.equal(entry.action, 'staff.updated');
    assert.deepEqual(entry.previous_value, { availability: 'available' });
    assert.deepEqual(entry.new_value, { availability: 'on_leave' });
  });

  it('deactivation signs the staff member out; reset issues a new temporary password', async () => {
    const session = (await request(app).post('/api/auth/login').send({ identifier: 'STF-E02', password: tempPassword })).body.data.accessToken;
    await api.post(`/api/admin/staff/${staffId}/status`, { isActive: false });
    assert.equal((await request(app).get('/api/auth/me').set(bearer(session))).status, 401);
    const denied = await request(app).post('/api/auth/login').send({ identifier: 'STF-E02', password: tempPassword });
    assert.equal(denied.body.error.code, 'ACCOUNT_DISABLED');

    await api.post(`/api/admin/staff/${staffId}/status`, { isActive: true });
    const reset = await api.post(`/api/admin/staff/${staffId}/reset-password`);
    const fresh = reset.body.data.temporaryPassword;
    assert.notEqual(fresh, tempPassword);
    assert.equal((await request(app).post('/api/auth/login').send({ identifier: 'STF-E02', password: tempPassword })).status, 401);
    assert.equal((await request(app).post('/api/auth/login').send({ identifier: 'STF-E02', password: fresh })).status, 200);

    const list = await api.get('/api/admin/staff?search=anil');
    assert.equal(list.body.data[0].workload.open, 0);
  });
});

describe('Hostels, blocks, floors and rooms', () => {
  let hostelId;
  let blockId;
  let floorId;
  let roomId;

  it('builds a hostel structure with audit entries', async () => {
    const hostel = await api.post('/api/admin/hostels', { name: 'Kaveri Hostel', code: 'kvh', hostelType: 'co_ed', wardenPhone: '98765 00099' });
    assert.equal(hostel.status, 201);
    hostelId = hostel.body.data.id;
    assert.equal(hostel.body.data.code, 'KVH');
    assert.equal((await api.post('/api/admin/hostels', { name: 'Another', code: 'KVH', hostelType: 'boys' })).status, 422);

    const withBlock = await api.post(`/api/admin/hostels/${hostelId}/blocks`, { name: 'Block A', code: 'a' });
    blockId = withBlock.body.data.blocks[0].id;
    await api.post(`/api/admin/blocks/${blockId}/floors`, { floorNumber: 1, label: 'First Floor' });
    await api.post(`/api/admin/blocks/${blockId}/floors`, { floorNumber: 2, label: 'Second Floor' });
    assert.equal((await api.post(`/api/admin/blocks/${blockId}/floors`, { floorNumber: 1 })).status, 422);
    const structure = (await api.get(`/api/admin/hostels/${hostelId}`)).body.data;
    floorId = structure.blocks[0].floors.find((floor) => floor.floorNumber === 1).id;

    const room = await api.post('/api/admin/rooms', { floorId, roomNumber: '101', capacity: 1 });
    assert.equal(room.status, 201);
    roomId = room.body.data.id;
    assert.equal(room.body.data.qr.status, 'active', 'each new room gets a QR code');
    assert.match(room.body.data.qr.registrationUrl, /\/register\/r\/[\w-]{43}$/);

    const hostelQrs = (await api.get('/api/admin/qr-codes/hostels')).body.data;
    const kaveri = hostelQrs.find((row) => row.id === hostelId);
    assert.equal(kaveri.qr.status, 'active', 'each new hostel gets a QR code');
    assert.match(kaveri.qr.registrationUrl, /\/register\/h\/[\w-]{43}$/);

    const bulk = await api.post('/api/admin/rooms/bulk', { floorId, from: 101, to: 104, capacity: 2 });
    assert.deepEqual(bulk.body.data, { created: ['102', '103', '104'], skipped: ['101'] });
  });

  it('protects non-empty blocks and floors', async () => {
    assert.equal((await api.del(`/api/admin/blocks/${blockId}`)).body.error.code, 'BLOCK_NOT_EMPTY');
    const empty = (await api.get(`/api/admin/hostels/${hostelId}`)).body.data.blocks[0].floors.find((floor) => floor.floorNumber === 2);
    assert.equal((await api.del(`/api/admin/floors/${empty.id}`)).status, 200);
  });

  it('assigns, transfers and vacates students with capacity checks', async () => {
    const priyaId = (await pool.query("SELECT user_id FROM students WHERE register_number = '22CSE1001'")).rows[0].user_id;
    const alreadyHasRoom = await api.post(`/api/admin/rooms/${roomId}/students`, { studentId: priyaId });
    assert.equal(alreadyHasRoom.body.error.code, 'ALREADY_HAS_ROOM');

    const moved = await api.post(`/api/admin/students/${priyaId}/transfer`, { roomId, notes: 'Requested a single room.' });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.data.room.roomNumber, '101');
    assert.equal(moved.body.data.roomHistory.length, 2);

    const lower = await api.patch(`/api/admin/rooms/${roomId}`, { capacity: 1, notes: 'Single' });
    assert.equal(lower.status, 200);
    const tooLow = await api.patch(`/api/admin/rooms/${roomId}`, { capacity: 0 });
    assert.equal(tooLow.status, 422);

    const vacated = await api.post(`/api/admin/students/${priyaId}/vacate`, {});
    assert.equal(vacated.body.data.room, null);
    const unassigned = await api.get('/api/admin/students?roomStatus=unassigned');
    assert.ok(unassigned.body.data.some((student) => student.id === priyaId));

    const assigned = await api.post(`/api/admin/rooms/${roomId}/students`, { studentId: priyaId });
    assert.equal(assigned.body.data.occupants[0].registerNumber, '22CSE1001');
    const actions = (await pool.query('SELECT action FROM admin_audit_logs')).rows.map((row) => row.action);
    for (const action of ['hostel.created', 'block.created', 'floor.created', 'room.created', 'room.bulk_created', 'student.transferred', 'student.vacated', 'room.student_assigned']) {
      assert.ok(actions.includes(action), action);
    }
  });
});

describe('QR code management', () => {
  it('regenerating revokes the old code; deactivating blocks registration', async () => {
    const oldToken = await qrToken('ABH', 'B', 'G02');
    const roomId = (await pool.query('SELECT room_id FROM room_qr_codes WHERE token = $1', [oldToken])).rows[0].room_id;

    const regenerated = await api.post(`/api/admin/rooms/${roomId}/qr/regenerate`);
    assert.equal(regenerated.body.data.qr.version, 2);
    assert.equal((await request(app).get(`/api/registration/qr/${oldToken}`)).status, 404, 'old printout no longer works');
    const newToken = regenerated.body.data.qr.registrationUrl.split('/').pop();
    assert.equal((await request(app).get(`/api/registration/qr/${newToken}`)).status, 200);

    await api.post(`/api/admin/rooms/${roomId}/qr/status`, { status: 'inactive' });
    assert.equal((await request(app).get(`/api/registration/qr/${newToken}`)).status, 404);
    await api.post(`/api/admin/rooms/${roomId}/qr/status`, { status: 'active' });
    assert.equal((await request(app).get(`/api/registration/qr/${newToken}`)).status, 200);

    assert.equal((await api.post('/api/admin/qr-codes/generate-missing')).body.data.generated, 0);
    const list = await api.get('/api/admin/qr-codes?qrStatus=active&pageSize=5');
    assert.equal(list.body.data.length, 5);
  });
});

describe('Hostel QR code management', () => {
  it('lists one code per hostel; regenerating revokes the old one; deactivating blocks registration', async () => {
    const list = (await api.get('/api/admin/qr-codes/hostels')).body.data;
    const abh = list.find((row) => row.code === 'ABH');
    assert.equal(abh.qr.status, 'active');
    assert.equal(abh.stats.floors, 6);
    assert.equal(abh.stats.rooms, 24);
    assert.equal(new Set(list.map((row) => row.id)).size, list.length, 'one entry per hostel');

    const oldToken = await hostelQrToken('ABH');
    const regenerated = await api.post(`/api/admin/hostels/${abh.id}/qr/regenerate`);
    assert.equal(regenerated.status, 200);
    assert.equal(regenerated.body.data.qr.version, abh.qr.version + 1);
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${oldToken}`)).status, 404, 'old printout no longer works');
    const newToken = regenerated.body.data.qr.registrationUrl.split('/').pop();
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${newToken}`)).status, 200);
    assert.equal((await lastAudit()).action, 'qr.regenerated');

    const off = await api.post(`/api/admin/hostels/${abh.id}/qr/status`, { status: 'inactive' });
    assert.equal(off.body.data.qr.status, 'inactive');
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${newToken}`)).status, 404);
    assert.equal((await lastAudit()).action, 'qr.deactivated');
    await api.post(`/api/admin/hostels/${abh.id}/qr/status`, { status: 'active' });
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${newToken}`)).status, 200);

    assert.equal((await api.post('/api/admin/hostels/999999/qr/regenerate')).status, 404);
  });
});

describe('Settings, dashboard, reports and audit logs', () => {
  it('settings change the complaint form and are audited', async () => {
    const saved = await api.put('/api/admin/settings', { maxImages: 2, slaHours: { low: 120, medium: 48, high: 12, emergency: 2 } });
    assert.equal(saved.body.data.maxImages, 2);
    const student = await loginAs(app, '22CSE1001');
    const options = await request(app).get('/api/student/complaint-options').set(bearer(student));
    assert.equal(options.body.data.uploads.maxImages, 2);
    assert.equal((await lastAudit()).action, 'settings.updated');
  });

  it('dashboard, reports and audit log endpoints return their sections', async () => {
    const dashboard = (await api.get('/api/admin/dashboard')).body.data;
    for (const key of ['total', 'pending', 'assigned', 'inProgress', 'completed', 'resolved', 'highPriority', 'emergency']) {
      assert.equal(typeof dashboard.cards[key], 'number', key);
    }
    assert.equal(dashboard.charts.monthly.length, 12);

    const report = (await api.get('/api/admin/reports?from=2020-01-01')).body.data;
    for (const key of ['summary', 'byCategory', 'byHostel', 'byBlock', 'byRoom', 'monthly', 'staff', 'overdue', 'reopened', 'feedback']) {
      assert.ok(key in report, key);
    }
    assert.ok(report.summary.total >= 1);

    const logs = await api.get('/api/admin/audit-logs?entityType=staff');
    assert.ok(logs.body.data.every((entry) => entry.entityType === 'staff'));
    assert.equal(logs.body.data[0].admin.name, 'Deputy Warden');
    const filters = (await api.get('/api/admin/audit-logs/filters')).body.data;
    assert.ok(filters.actions.includes('staff.created'));
  });
});
