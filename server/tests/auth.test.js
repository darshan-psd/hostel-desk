import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, pool } from '../src/config/db.js';
import { testOutbox } from '../src/integrations/email/index.js';
import { resetTestDatabase } from './helpers/testDb.js';

const app = createApp();

const STUDENT = { identifier: '22CSE1001', password: 'Demo@12345' };
const STAFF = { identifier: 'STF-E01', password: 'Demo@12345' };
const ADMIN = { identifier: 'admin1@example.com', password: 'Admin@12345' };

const login = (credentials) => request(app).post('/api/auth/login').send(credentials);
const refreshCookie = (res) => res.headers['set-cookie']?.find((cookie) => cookie.startsWith('hmd_rt='));
const cookieValue = (setCookie) => setCookie.split(';')[0];
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

before(resetTestDatabase);
after(closePool);

describe('POST /api/auth/login', () => {
  it('signs a student in by register number (case-insensitive) and sets an httpOnly refresh cookie', async () => {
    const res = await login({ ...STUDENT, identifier: '22cse1001' });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.user.role, 'student');
    assert.equal(res.body.data.user.student.registerNumber, '22CSE1001');
    assert.equal(res.body.data.user.student.room.roomNumber, '101');
    assert.equal(res.body.data.user.student.room.hostel.code, 'NGH');
    assert.equal(res.body.data.user.password_hash, undefined);

    const cookie = refreshCookie(res);
    assert.ok(cookie, 'refresh cookie is set');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\/api\/auth/);
  });

  it('signs staff in by staff ID and admins by email', async () => {
    const staff = await login(STAFF);
    assert.equal(staff.status, 200);
    assert.equal(staff.body.data.user.role, 'staff');
    assert.equal(staff.body.data.user.staff.category.name, 'Electrical');

    const admin = await login(ADMIN);
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.user.role, 'admin');
    assert.equal(admin.body.data.user.admin.adminCode, 'ADM-01');
  });

  it('gives the same generic error for a wrong password and an unknown account', async () => {
    const wrongPassword = await login({ identifier: 'STF-P01', password: 'wrong-password1' });
    const unknown = await login({ identifier: 'nobody@example.com', password: 'wrong-password1' });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.body.error, unknown.body.error);
  });

  it('returns field-level validation errors', async () => {
    const res = await login({ identifier: '   ' });
    assert.equal(res.status, 422);
    assert.ok(res.body.error.details.fields.identifier);
    assert.ok(res.body.error.details.fields.password);
  });

  it('locks an account after repeated failures, even for the correct password', async () => {
    const target = { identifier: 'STF-F01', password: 'Demo@12345' };
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await login({ ...target, password: `wrong-${attempt}x` });
      assert.equal(res.status, 401);
    }
    const fifth = await login({ ...target, password: 'wrong-5x' });
    assert.equal(fifth.status, 423);
    assert.equal(fifth.body.error.code, 'ACCOUNT_LOCKED');

    const correct = await login(target);
    assert.equal(correct.status, 423);

    await pool.query("UPDATE users SET locked_until = NULL WHERE email = 'joseph.thomas@example.com'");
    assert.equal((await login(target)).status, 200);
  });

  it('only reveals that an account is deactivated after a correct password', async () => {
    await pool.query("UPDATE users SET is_active = false WHERE email = 'arjun.mehta@example.com'");
    const wrong = await login({ identifier: 'STF-N01', password: 'wrong-password1' });
    assert.equal(wrong.status, 401);
    const right = await login({ identifier: 'STF-N01', password: 'Demo@12345' });
    assert.equal(right.status, 403);
    assert.equal(right.body.error.code, 'ACCOUNT_DISABLED');
    await pool.query("UPDATE users SET is_active = true WHERE email = 'arjun.mehta@example.com'");
  });
});

describe('Role-based access control (backend enforced)', () => {
  it('requires authentication', async () => {
    const res = await request(app).get('/api/admin/admins');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'AUTH_REQUIRED');
  });

  it('rejects a tampered token', async () => {
    const { body } = await login(STUDENT);
    const res = await request(app).get('/api/auth/me').set(bearer(`${body.data.accessToken}x`));
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'INVALID_TOKEN');
  });

  it('blocks students and staff from admin APIs', async () => {
    for (const credentials of [STUDENT, STAFF]) {
      const { body } = await login(credentials);
      const res = await request(app).get('/api/admin/admins').set(bearer(body.data.accessToken));
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
    }
  });

  it('makes admins with a temporary password change it before using admin APIs', async () => {
    const { body } = await login(ADMIN);
    const token = body.data.accessToken;
    assert.equal(body.data.user.mustChangePassword, true);

    const blocked = await request(app).get('/api/admin/admins').set(bearer(token));
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED');

    const me = await request(app).get('/api/auth/me').set(bearer(token));
    assert.equal(me.status, 200);

    const wrongCurrent = await request(app)
      .post('/api/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: 'not-it-123', newPassword: 'Warden@2026' });
    assert.equal(wrongCurrent.status, 422);
    assert.ok(wrongCurrent.body.error.details.fields.currentPassword);

    const weak = await request(app)
      .post('/api/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: ADMIN.password, newPassword: 'short' });
    assert.equal(weak.status, 422);
    assert.ok(weak.body.error.details.fields.newPassword);

    const changed = await request(app)
      .post('/api/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword: ADMIN.password, newPassword: 'Warden@2026' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.mustChangePassword, false);

    const allowed = await request(app).get('/api/admin/admins').set(bearer(token));
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.data.length, 3);
    assert.deepEqual(allowed.body.data.map((admin) => admin.adminCode), ['ADM-01', 'ADM-02', 'ADM-03']);
  });
});

describe('Sessions', () => {
  it('rotates the refresh token on every refresh', async () => {
    const res = await login(STUDENT);
    const original = cookieValue(refreshCookie(res));

    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', original);
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.body.data.accessToken);
    assert.equal(refreshed.body.data.user.role, 'student');
    const rotated = refreshCookie(refreshed);
    assert.ok(rotated);
    assert.notEqual(cookieValue(rotated), original);
  });

  it('tolerates a concurrent refresh with the just-replaced token, without issuing a new cookie', async () => {
    const original = cookieValue(refreshCookie(await login(STUDENT)));
    await request(app).post('/api/auth/refresh').set('Cookie', original);

    const late = await request(app).post('/api/auth/refresh').set('Cookie', original);
    assert.equal(late.status, 200);
    assert.ok(late.body.data.accessToken);
    assert.equal(refreshCookie(late), undefined, 'browser keeps the cookie from the winning refresh');
  });

  it('revokes the whole session when an old refresh token is replayed later', async () => {
    const original = cookieValue(refreshCookie(await login(STUDENT)));
    const first = await request(app).post('/api/auth/refresh').set('Cookie', original);
    const current = cookieValue(refreshCookie(first));
    await pool.query("UPDATE auth_sessions SET rotated_at = now() - interval '10 minutes' WHERE rotated_at IS NOT NULL");

    const replay = await request(app).post('/api/auth/refresh').set('Cookie', original);
    assert.equal(replay.status, 401);

    const legit = await request(app).post('/api/auth/refresh').set('Cookie', current);
    assert.equal(legit.status, 401, 'the legitimate token dies with the compromised session');
  });

  it('logout invalidates both the refresh cookie and the access token immediately', async () => {
    const res = await login(STUDENT);
    const cookie = cookieValue(refreshCookie(res));
    const token = res.body.data.accessToken;

    const out = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    assert.equal(out.status, 204);

    const me = await request(app).get('/api/auth/me').set(bearer(token));
    assert.equal(me.status, 401);
    assert.equal(me.body.error.code, 'SESSION_INVALID');

    const refresh = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    assert.equal(refresh.status, 401);
  });

  it('changing the password signs out other devices but keeps the current one', async () => {
    const credentials = { identifier: 'STF-P01', password: 'Demo@12345' };
    const deviceA = (await login(credentials)).body.data.accessToken;
    const deviceB = (await login(credentials)).body.data.accessToken;

    const changed = await request(app)
      .post('/api/auth/change-password')
      .set(bearer(deviceA))
      .send({ currentPassword: credentials.password, newPassword: 'Plumber@2026' });
    assert.equal(changed.status, 200);

    assert.equal((await request(app).get('/api/auth/me').set(bearer(deviceA))).status, 200);
    assert.equal((await request(app).get('/api/auth/me').set(bearer(deviceB))).status, 401);
  });
});

describe('Password reset', () => {
  it('responds identically whether or not the account exists', async () => {
    const before = testOutbox.length;
    const unknown = await request(app).post('/api/auth/forgot-password').send({ identifier: 'ghost@example.com' });
    assert.equal(testOutbox.length, before, 'no email for unknown accounts');

    const known = await request(app).post('/api/auth/forgot-password').send({ identifier: '22CSE1001' });
    assert.equal(testOutbox.length, before + 1);

    assert.equal(unknown.status, 200);
    assert.equal(known.status, 200);
    assert.equal(unknown.body.message, known.body.message);
  });

  it('resets the password with the emailed link exactly once and signs out existing sessions', async () => {
    const session = (await login(STUDENT)).body.data.accessToken;

    await request(app).post('/api/auth/forgot-password').send({ identifier: 'priya.sharma@example.com' });
    const email = testOutbox.at(-1);
    assert.equal(email.to, 'priya.sharma@example.com');
    const token = email.text.match(/#token=([\w-]+)/)?.[1];
    assert.ok(token, 'email contains a reset link');

    const reset = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'Hostel@2026' });
    assert.equal(reset.status, 200);

    assert.equal((await request(app).get('/api/auth/me').set(bearer(session))).status, 401);
    assert.equal((await login(STUDENT)).status, 401, 'old password no longer works');
    assert.equal((await login({ ...STUDENT, password: 'Hostel@2026' })).status, 200);

    const reuse = await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'Another@2026' });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.body.error.code, 'RESET_TOKEN_INVALID');
  });
});
