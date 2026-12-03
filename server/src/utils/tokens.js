import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const ISSUER = 'hostel-desk-api';
const AUDIENCE = 'hostel-desk-web';

/** Short-lived access token. `sid` ties it to a revocable auth session. */
export function signAccessToken({ userId, role, sessionId }) {
  return jwt.sign({ role, sid: sessionId }, env.JWT_ACCESS_SECRET, {
    subject: String(userId),
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithm: 'HS256',
  });
}

/** Throws jsonwebtoken errors (TokenExpiredError, JsonWebTokenError) on failure. */
export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: ISSUER,
    audience: AUDIENCE,
    algorithms: ['HS256'],
  });
  return { userId: Number(payload.sub), role: payload.role, sessionId: payload.sid };
}

/** Cryptographically random URL-safe token. */
export function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex digest. Used to store tokens without keeping the raw value. */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Temporary password that satisfies the password policy (letters + digits, 12 chars). */
export function generateTempPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
  const pick = (alphabet) => alphabet[crypto.randomInt(alphabet.length)];
  const body = Array.from({ length: 9 }, () => pick(`${letters}23456789`)).join('');
  return `${pick(letters).toUpperCase()}${body}${crypto.randomInt(10, 100)}`.slice(0, 12);
}

/** Random numeric code such as an OTP, zero-padded to `length` digits. */
export function generateNumericCode(length = 6) {
  return crypto.randomInt(0, 10 ** length).toString().padStart(length, '0');
}
