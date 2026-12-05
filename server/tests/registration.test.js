import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { testOutbox } from '../src/integrations/email/index.js';
import { bearer, hostelQrToken, qrToken } from './helpers/fixtures.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();

// Roster entries from the demo seed that are not yet registered.
const KARTHIK = {
  fullName: 'Karthik Reddy',
  registerNumber: '23MEC1003',
  department: 'Mechanical Engineering',
  academicYear: 2,
  email: 'karthik.reddy@example.com',
  mobile: '98765 43210',
};
const ANANYA = {
  fullName: 'Ananya Iyer',
  registerNumber: '23CSE1004',
  department: 'Computer Science and Engineering',
  academicYear: 2,
  email: 'ananya.iyer@example.com',
  mobile: '9876543211',
};

// Roster entries used by the hostel QR tests.
const FAISAL = {
  fullName: 'Mohammed Faisal',
  registerNumber: '24EEE1005',
  department: 'Electrical and Electronics Engineering',
  academicYear: 1,
  email: 'mohammed.faisal@example.com',
  mobile: '9876502005',
};
const SNEHA = {
  fullName: 'Sneha Patel',
  registerNumber: '24CIV1006',
  department: 'Civil Engineering',
  academicYear: 1,
  email: 'sneha.patel@example.com',
  mobile: '9876502006',
};

const start = (body) => request(app).post('/api/registration/start').send(body);
const complete = (body) => request(app).post('/api/registration/complete').send(body);
const lastCode = () => testOutbox.at(-1).text.match(/\b(\d{6})\b/)[1];

let tokenG01;
let tokenG02;

before(async () => {
  await resetTestDatabase();
  tokenG01 = await qrToken('ABH', 'A', 'G01');
  tokenG02 = await qrToken('ABH', 'A', 'G02');
});
after(closePool);

describe('GET /api/registration/qr/:token', () => {
  it('identifies the hostel, block and room behind a QR code and counts the scan', async () => {
    const res = await request(app).get(`/api/registration/qr/${tokenG01}`);
    assert.equal(res.status, 200);
    const { room, departments } = res.body.data;
    assert.equal(room.hostel.name, 'Aravali Boys Hostel');
    assert.equal(room.block.name, 'Block A');
    assert.equal(room.roomNumber, 'G01');
    assert.equal(room.floor.label, 'Ground Floor');
    assert.equal(room.isFull, false);
    assert.ok(departments.includes('Mechanical Engineering'));
    assert.equal(res.body.data.room.id, undefined, 'internal ids are not exposed');

    const { rows } = await pool.query('SELECT scan_count FROM room_qr_codes WHERE token = $1', [tokenG01]);
    assert.equal(rows[0].scan_count, 1);
  });

  it('rejects malformed, unknown and deactivated codes', async () => {
    assert.equal((await request(app).get('/api/registration/qr/short')).status, 422);
    const unknown = await request(app).get(`/api/registration/qr/${'x'.repeat(43)}`);
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error.code, 'QR_INVALID');

    const token = await qrToken('ABH', 'B', 'G01');
    await pool.query("UPDATE room_qr_codes SET status = 'inactive' WHERE token = $1", [token]);
    assert.equal((await request(app).get(`/api/registration/qr/${token}`)).status, 404);
  });
});

describe('POST /api/registration/start (identity verification)', () => {
  it('rejects a register number that is not on the college roster', async () => {
    const res = await start({ ...KARTHIK, registerNumber: '99XXX9999', qrToken: tokenG01 });
    assert.equal(res.status, 422);
    assert.ok(res.body.error.details.fields.registerNumber);
  });

  it('rejects details that do not match the roster record', async () => {
    const wrongName = await start({ ...KARTHIK, fullName: 'Someone Else', qrToken: tokenG01 });
    assert.equal(wrongName.status, 400);
    assert.equal(wrongName.body.error.code, 'DETAILS_MISMATCH');

    const wrongYear = await start({ ...KARTHIK, academicYear: 4, qrToken: tokenG01 });
    assert.equal(wrongYear.body.error.code, 'DETAILS_MISMATCH');
  });

  it('requires the college email on record and hints at it', async () => {
    const res = await start({ ...KARTHIK, email: 'personal@gmail.com', qrToken: tokenG01 });
    assert.equal(res.status, 422);
    assert.match(res.body.error.details.fields.email, /ka•+y@example\.com/);
  });

  it('refuses register numbers that already have an account', async () => {
    const res = await start({
      fullName: 'Priya Sharma',
      registerNumber: '22CSE1001',
      department: 'Computer Science and Engineering',
      academicYear: 3,
      email: 'priya.sharma@example.com',
      mobile: '9876502001',
      qrToken: tokenG01,
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ALREADY_REGISTERED');
  });

  it('refuses a full room', async () => {
    const token = await qrToken('NGH', 'A', '101'); // the demo student lives here
    await pool.query(
      "UPDATE rooms SET capacity = 1 WHERE id = (SELECT room_id FROM room_qr_codes WHERE token = $1)",
      [token],
    );
    const res = await start({ ...ANANYA, qrToken: token });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ROOM_FULL');
  });

  it('accepts names regardless of case, spacing and punctuation, and emails a code', async () => {
    const before = testOutbox.length;
    const res = await start({ ...KARTHIK, fullName: '  karthik   REDDY. ', qrToken: tokenG01 });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.verificationId);
    assert.match(res.body.data.destination, /@example\.com$/);
    assert.equal(res.body.data.devCode, undefined, 'codes are never returned unless DEV_SHOW_OTP is on');
    assert.equal(testOutbox.length, before + 1);
    assert.equal(testOutbox.at(-1).to, KARTHIK.email);
    assert.match(testOutbox.at(-1).text, /Room G01, Block A, Aravali Boys Hostel/);
  });
});

describe('POST /api/registration/complete', () => {
  it('creates the account, links the QR room and signs the student in', async () => {
    const started = await start({ ...KARTHIK, qrToken: tokenG01 });
    const { verificationId } = started.body.data;
    const code = lastCode();

    const wrong = await complete({ verificationId, code: code === '000000' ? '111111' : '000000', password: 'Hostel@2026' });
    assert.equal(wrong.status, 422);
    assert.match(wrong.body.error.details.fields.code, /4 attempts left/);

    const res = await complete({ verificationId, code, password: 'Hostel@2026' });
    assert.equal(res.status, 201);
    const { user, accessToken } = res.body.data;
    assert.ok(accessToken);
    assert.ok(res.headers['set-cookie']?.some((cookie) => cookie.startsWith('hmd_rt=')));
    assert.equal(user.role, 'student');
    assert.equal(user.fullName, 'Karthik Reddy', 'official roster name is used');
    assert.equal(user.mobile, '9876543210', 'mobile is normalised');
    assert.equal(user.student.registerNumber, '23MEC1003');
    assert.equal(user.student.room.roomNumber, 'G01');
    assert.equal(user.student.room.hostel.code, 'ABH');
    assert.ok(user.student.verifiedAt);

    const { rows } = await pool.query(
      `SELECT s.verification_method, ra.source FROM students s
         JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
        WHERE s.register_number = '23MEC1003'`,
    );
    assert.deepEqual(rows[0], { verification_method: 'registry_otp', source: 'qr_registration' });

    // The new account works with a normal sign-in afterwards — no QR needed.
    const login = await request(app).post('/api/auth/login').send({ identifier: '23MEC1003', password: 'Hostel@2026' });
    assert.equal(login.status, 200);
    assert.equal((await request(app).get('/api/student/dashboard').set(bearer(accessToken))).status, 200);

    const reuse = await complete({ verificationId, code, password: 'Hostel@2026' });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.body.error.code, 'VERIFICATION_EXPIRED');
  });

  it('locks a verification after five wrong codes, even for the right code', async () => {
    const started = await start({ ...ANANYA, qrToken: tokenG02 });
    const { verificationId } = started.body.data;
    const code = lastCode();
    const wrongCode = code === '123456' ? '654321' : '123456';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal((await complete({ verificationId, code: wrongCode, password: 'Hostel@2026' })).status, 422);
    }
    const locked = await complete({ verificationId, code, password: 'Hostel@2026' });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');
  });

  it('rate-limits resends and invalidates the previous code', async () => {
    const started = await start({ ...ANANYA, qrToken: tokenG02 });
    const { verificationId } = started.body.data;
    const firstCode = lastCode();

    const tooSoon = await request(app).post('/api/registration/resend').send({ verificationId });
    assert.equal(tooSoon.status, 429);
    assert.equal(tooSoon.body.error.code, 'RESEND_TOO_SOON');

    await pool.query("UPDATE otp_verifications SET last_sent_at = now() - interval '2 minutes' WHERE id = $1", [verificationId]);
    const resent = await request(app).post('/api/registration/resend').send({ verificationId });
    assert.equal(resent.status, 200);
    const secondCode = lastCode();

    if (firstCode !== secondCode) {
      const stale = await complete({ verificationId, code: firstCode, password: 'Hostel@2026' });
      assert.equal(stale.status, 422);
    }
    const ok = await complete({ verificationId, code: secondCode, password: 'Hostel@2026' });
    assert.equal(ok.status, 201);
  });

  it('validates the password policy', async () => {
    const res = await complete({ verificationId: crypto.randomUUID(), code: '123456', password: 'short' });
    assert.equal(res.status, 422);
    assert.ok(res.body.error.details.fields.password);
  });
});

describe('Hostel QR code (one code per hostel)', () => {
  let hostelToken;
  before(async () => {
    hostelToken = await hostelQrToken('ABH');
  });

  it('lists the hostel\'s blocks, floors and rooms to choose from and counts the scan', async () => {
    const res = await request(app).get(`/api/registration/hostel-qr/${hostelToken}`);
    assert.equal(res.status, 200);
    const { hostel, blocks, departments } = res.body.data;
    assert.deepEqual(hostel, { name: 'Aravali Boys Hostel', code: 'ABH', type: 'boys' });
    assert.deepEqual(blocks.map((block) => block.code), ['A', 'B']);
    assert.deepEqual(blocks[0].floors.map((floor) => floor.number), [0, 1, 2]);
    assert.equal(blocks[0].floors[0].label, 'Ground Floor');
    assert.deepEqual(blocks[0].floors[0].rooms.map((room) => room.roomNumber), ['G01', 'G02', 'G03', 'G04']);
    assert.ok(departments.includes('Civil Engineering'));
    assert.ok(!JSON.stringify(res.body.data).includes('"id"'), 'internal ids are not exposed');

    const { rows } = await pool.query('SELECT scan_count FROM hostel_qr_codes WHERE token = $1', [hostelToken]);
    assert.equal(rows[0].scan_count, 1);
  });

  it('rejects unknown and deactivated hostel codes, and room codes used as hostel codes', async () => {
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${'y'.repeat(43)}`)).body.error.code, 'QR_INVALID');
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${tokenG01}`)).status, 404);

    const girls = await hostelQrToken('NGH');
    await pool.query("UPDATE hostel_qr_codes SET status = 'inactive' WHERE token = $1", [girls]);
    assert.equal((await request(app).get(`/api/registration/hostel-qr/${girls}`)).status, 404);
    assert.equal((await start({ ...FAISAL, hostelQrToken: girls, blockCode: 'A', roomNumber: '102' })).status, 404);
    await pool.query("UPDATE hostel_qr_codes SET status = 'active' WHERE token = $1", [girls]);
  });

  it('requires a room, and only accepts rooms in that hostel', async () => {
    const missing = await start({ ...FAISAL, hostelQrToken: hostelToken });
    assert.equal(missing.status, 422);
    assert.ok(missing.body.error.details.fields.roomNumber);
    assert.ok(missing.body.error.details.fields.blockCode);

    const unknown = await start({ ...FAISAL, hostelQrToken: hostelToken, blockCode: 'A', roomNumber: '999' });
    assert.equal(unknown.status, 422);
    assert.match(unknown.body.error.details.fields.roomNumber, /not available/);

    // NGH has a Block A room 102 too, but this is the ABH code — so ABH's room 102 is the one picked.
    await pool.query("UPDATE rooms SET is_active = false WHERE room_number = '102' AND block_id = (SELECT b.id FROM blocks b JOIN hostels h ON h.id = b.hostel_id WHERE h.code = 'ABH' AND b.code = 'A')");
    const inactive = await start({ ...FAISAL, hostelQrToken: hostelToken, blockCode: 'A', roomNumber: '102' });
    assert.equal(inactive.status, 422);
    await pool.query("UPDATE rooms SET is_active = true WHERE room_number = '102'");

    assert.equal((await start({ ...FAISAL })).status, 422, 'some QR code is required');
  });

  it('registers the student into the room they picked', async () => {
    const started = await start({ ...FAISAL, hostelQrToken: hostelToken, blockCode: 'b', roomNumber: '201' });
    assert.equal(started.status, 200);
    assert.match(testOutbox.at(-1).text, /Room 201, Block B, Aravali Boys Hostel/);

    const res = await complete({ verificationId: started.body.data.verificationId, code: lastCode(), password: 'Hostel@2026' });
    assert.equal(res.status, 201);
    const { room } = res.body.data.user.student;
    assert.equal(room.roomNumber, '201');
    assert.equal(room.block.code, 'B');
    assert.equal(room.hostel.code, 'ABH');

    const { rows } = await pool.query(
      `SELECT ra.source, ra.notes FROM room_assignments ra JOIN students s ON s.user_id = ra.student_id
        WHERE s.register_number = '24EEE1005' AND ra.vacated_at IS NULL`,
    );
    assert.equal(rows[0].source, 'qr_registration');
    assert.match(rows[0].notes, /^Hostel QR code #\d+$/);
  });

  it('refuses a full room picked from the hostel code', async () => {
    await pool.query(
      "UPDATE rooms SET capacity = 1 WHERE room_number = '201' AND block_id = (SELECT b.id FROM blocks b JOIN hostels h ON h.id = b.hostel_id WHERE h.code = 'ABH' AND b.code = 'B')",
    );
    const listing = await request(app).get(`/api/registration/hostel-qr/${hostelToken}`);
    const floor2 = listing.body.data.blocks[1].floors.find((floor) => floor.number === 2);
    assert.equal(floor2.rooms.find((room) => room.roomNumber === '201').isFull, true);

    const res = await start({ ...SNEHA, hostelQrToken: hostelToken, blockCode: 'B', roomNumber: '201' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ROOM_FULL');
  });
});

describe('Signed-in students', () => {
  it('can link a room by QR when they have none, but not change rooms themselves', async () => {
    const token = await request(app).post('/api/auth/login').send({ identifier: '23MEC1003', password: 'Hostel@2026' });
    const accessToken = token.body.data.accessToken;
    await pool.query(
      "UPDATE room_assignments SET vacated_at = now() WHERE student_id = (SELECT user_id FROM students WHERE register_number = '23MEC1003')",
    );

    const target = await qrToken('ABH', 'A', '101');
    const linked = await request(app).post('/api/student/room/link').set(bearer(accessToken)).send({ qrToken: target });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.data.student.room.roomNumber, '101');

    const again = await request(app).post('/api/student/room/link').set(bearer(accessToken)).send({ qrToken: tokenG01 });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_HAS_ROOM');
  });

  it('can link a room picked from the hostel QR code', async () => {
    const login = await request(app).post('/api/auth/login').send({ identifier: '24EEE1005', password: 'Hostel@2026' });
    const accessToken = login.body.data.accessToken;
    await pool.query(
      "UPDATE room_assignments SET vacated_at = now() WHERE student_id = (SELECT user_id FROM students WHERE register_number = '24EEE1005')",
    );

    const hostelToken = await hostelQrToken('ABH');
    const noRoom = await request(app).post('/api/student/room/link').set(bearer(accessToken)).send({ hostelQrToken: hostelToken });
    assert.equal(noRoom.status, 422);

    const linked = await request(app)
      .post('/api/student/room/link')
      .set(bearer(accessToken))
      .send({ hostelQrToken: hostelToken, blockCode: 'A', roomNumber: '202' });
    assert.equal(linked.status, 200);
    assert.equal(linked.body.data.student.room.roomNumber, '202');
  });

  it('can update their mobile number, with validation', async () => {
    const login = await request(app).post('/api/auth/login').send({ identifier: '22CSE1001', password: 'Demo@12345' });
    const accessToken = login.body.data.accessToken;

    const bad = await request(app).patch('/api/student/profile').set(bearer(accessToken)).send({ mobile: '12ab' });
    assert.equal(bad.status, 422);

    const ok = await request(app).patch('/api/student/profile').set(bearer(accessToken)).send({ mobile: '+91 98765-00000' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.mobile, '+919876500000');
  });

  it('student APIs are closed to staff and admins', async () => {
    const staff = await request(app).post('/api/auth/login').send({ identifier: 'STF-E01', password: 'Demo@12345' });
    const res = await request(app).patch('/api/student/profile').set(bearer(staff.body.data.accessToken)).send({ mobile: '9876500000' });
    assert.equal(res.status, 403);
  });
});
