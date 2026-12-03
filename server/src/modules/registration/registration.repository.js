import { pool } from '../../config/db.js';

export const OTP_PURPOSE = 'student_registration';

export async function countRecentOtps(subjectRef, withinMinutes, db = pool) {
  const { rows } = await db.query(
    `SELECT count(*) AS total FROM otp_verifications
      WHERE purpose = $1 AND subject_ref = $2 AND created_at > now() - make_interval(mins => $3::int)`,
    [OTP_PURPOSE, subjectRef, withinMinutes],
  );
  return rows[0].total;
}

/** Retire any earlier, unfinished verification for the same register number. */
export async function closeOpenOtps(subjectRef, db = pool) {
  await db.query(
    'UPDATE otp_verifications SET consumed_at = now() WHERE purpose = $1 AND subject_ref = $2 AND consumed_at IS NULL',
    [OTP_PURPOSE, subjectRef],
  );
}

export async function createOtp({ id, destination, subjectRef, codeHash, expiresAt, ip, context }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO otp_verifications (id, purpose, channel, destination, subject_ref, code_hash, expires_at, request_ip, context)
     VALUES ($1, $2, 'email', $3, $4, $5, $6, $7, $8)
     RETURNING id, expires_at, last_sent_at`,
    [id, OTP_PURPOSE, destination, subjectRef, codeHash, expiresAt, ip, JSON.stringify(context)],
  );
  return rows[0];
}

export async function findOtp(id, db = pool) {
  const { rows } = await db.query('SELECT * FROM otp_verifications WHERE id = $1 AND purpose = $2', [id, OTP_PURPOSE]);
  return rows[0] ?? null;
}

/**
 * Atomically use up one attempt BEFORE the code is compared, so parallel
 * guesses can never exceed max_attempts. Returns null if no attempt is available.
 */
export async function claimAttempt(id, db = pool) {
  const { rows } = await db.query(
    `UPDATE otp_verifications SET attempts = attempts + 1
      WHERE id = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now() AND attempts < max_attempts
  RETURNING *`,
    [id, OTP_PURPOSE],
  );
  return rows[0] ?? null;
}

export async function lockOtp(id, db) {
  const { rows } = await db.query('SELECT * FROM otp_verifications WHERE id = $1 AND purpose = $2 FOR UPDATE', [
    id,
    OTP_PURPOSE,
  ]);
  return rows[0] ?? null;
}

export async function markOtpConsumed(id, db) {
  await db.query('UPDATE otp_verifications SET verified_at = now(), consumed_at = now() WHERE id = $1', [id]);
}

export async function replaceOtpCode(id, { codeHash, expiresAt }, db = pool) {
  const { rows } = await db.query(
    `UPDATE otp_verifications
        SET code_hash = $2, attempts = 0, expires_at = $3, resend_count = resend_count + 1, last_sent_at = now()
      WHERE id = $1 AND consumed_at IS NULL
  RETURNING *`,
    [id, codeHash, expiresAt],
  );
  return rows[0] ?? null;
}
