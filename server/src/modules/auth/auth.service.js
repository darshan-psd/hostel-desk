import { env } from '../../config/env.js';
import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { equaliseLoginTiming, hashPassword, verifyPassword } from '../../utils/password.js';
import { generateToken, hashToken, signAccessToken } from '../../utils/tokens.js';
import { sendEmail } from '../../integrations/email/index.js';
import * as usersRepository from '../users/users.repository.js';
import { getUserProfile } from '../users/users.service.js';
import * as authRepository from './auth.repository.js';

/**
 * If two requests refresh with the same token at nearly the same moment
 * (e.g. two browser tabs), the loser presents the just-replaced token.
 * Within this window that is treated as benign; afterwards it is treated as
 * token theft and the session is revoked.
 */
const ROTATION_GRACE_MS = 60_000;

const invalidCredentials = () =>
  ApiError.unauthorized('Incorrect email/ID or password.', 'INVALID_CREDENTIALS');

const sessionExpired = () =>
  ApiError.unauthorized('Your session has ended. Please sign in again.', 'SESSION_INVALID');

function refreshExpiry() {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function lockedError(lockedUntil) {
  const minutes = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 60_000));
  return ApiError.locked(
    `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`,
    'ACCOUNT_LOCKED',
  );
}

/**
 * Open a new session for an already-authenticated user (sign-in, registration).
 * Pass a transaction client as `db` to make the session part of that transaction.
 */
export async function startSession(user, meta, db = pool) {
  const refreshToken = generateToken(48);
  const refreshExpiresAt = refreshExpiry();
  const session = await authRepository.createSession(
    { userId: user.id, tokenHash: hashToken(refreshToken), expiresAt: refreshExpiresAt, ip: meta.ip, userAgent: meta.userAgent },
    db,
  );
  const accessToken = signAccessToken({ userId: user.id, role: user.role, sessionId: session.id });
  return { accessToken, refreshToken, refreshExpiresAt, user: await getUserProfile(user.id, db) };
}

// ─── Sign in / out ──────────────────────────────────────────────────────────

const INACTIVE_STUDENT_MESSAGES = {
  deactivated:
    'Your student account has been deactivated (for example after graduation or leaving the hostel). Your complaint history is kept. Contact the hostel office if this is a mistake.',
  suspended: 'Your student account is suspended. Please contact the hostel office.',
  inactive: 'Your student account is inactive. Please contact the hostel office.',
};

function logAttempt(entry, meta) {
  authRepository
    .recordLoginAttempt({ ...entry, ip: meta.ip, userAgent: meta.userAgent })
    .catch((err) => logger.warn('Could not record sign-in attempt', err));
}

export async function login({ identifier, password }, meta) {
  const candidate = await usersRepository.findLoginCandidate(identifier);

  if (!candidate) {
    await equaliseLoginTiming(password);
    logAttempt({ identifier, success: false, reason: 'unknown_identifier' }, meta);
    throw invalidCredentials();
  }

  if (candidate.locked_until && new Date(candidate.locked_until) > new Date()) {
    logAttempt({ userId: candidate.id, identifier, success: false, reason: 'locked' }, meta);
    throw lockedError(candidate.locked_until);
  }

  const passwordOk = await verifyPassword(password, candidate.password_hash);
  if (!passwordOk) {
    const result = await usersRepository.recordFailedLogin(candidate.id, {
      maxAttempts: env.LOGIN_MAX_ATTEMPTS,
      lockMinutes: env.LOGIN_LOCK_MINUTES,
    });
    logAttempt({ userId: candidate.id, identifier, success: false, reason: 'bad_password' }, meta);
    if (result?.locked_until && new Date(result.locked_until) > new Date()) {
      throw lockedError(result.locked_until);
    }
    throw invalidCredentials();
  }

  // Only reveal account status once the password is proven correct.
  if (!candidate.is_active) {
    logAttempt({ userId: candidate.id, identifier, success: false, reason: 'inactive' }, meta);
    const studentMessage = INACTIVE_STUDENT_MESSAGES[candidate.student_account_status];
    throw ApiError.forbidden(studentMessage ?? 'Your account has been deactivated. Please contact the hostel office.', 'ACCOUNT_DISABLED');
  }

  await usersRepository.recordSuccessfulLogin(candidate.id);
  logAttempt({ userId: candidate.id, identifier, success: true }, meta);
  authRepository.pruneStaleSessions(candidate.id).catch((err) => logger.warn('Session pruning failed', err));

  return startSession(candidate, meta);
}

/**
 * Exchange a refresh token for a new access token, rotating the refresh token.
 * Returns `refreshToken: null` when no new cookie should be set (concurrent refresh).
 */
export async function refresh(refreshToken, meta) {
  if (!refreshToken) throw ApiError.unauthorized('No active session.', 'NO_SESSION');

  const presentedHash = hashToken(refreshToken);
  const session = await authRepository.findSessionByTokenHash(presentedHash);
  if (!session || session.revoked_at || new Date(session.expires_at) <= new Date()) {
    throw sessionExpired();
  }

  const user = await usersRepository.findAuthState(session.user_id);
  if (!user || !user.is_active) {
    await authRepository.revokeSession(session.id, 'account_inactive');
    throw ApiError.unauthorized('Your account is no longer active. Please contact the hostel office.', 'ACCOUNT_DISABLED');
  }

  const issueAccess = async (newRefreshToken, refreshExpiresAt) => ({
    accessToken: signAccessToken({ userId: user.id, role: user.role, sessionId: session.id }),
    refreshToken: newRefreshToken,
    refreshExpiresAt,
    user: await getUserProfile(user.id),
  });

  const isCurrentToken = session.refresh_token_hash === presentedHash;
  if (isCurrentToken) {
    const newRefreshToken = generateToken(48);
    const refreshExpiresAt = refreshExpiry();
    const rotated = await authRepository.rotateSession({
      sessionId: session.id,
      currentHash: presentedHash,
      newHash: hashToken(newRefreshToken),
      expiresAt: refreshExpiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    // Lost a race with a parallel refresh: the browser already has the winner's cookie.
    return rotated ? issueAccess(newRefreshToken, refreshExpiresAt) : issueAccess(null, null);
  }

  // The presented token is the one that was just replaced.
  const rotatedRecently =
    session.rotated_at && Date.now() - new Date(session.rotated_at).getTime() < ROTATION_GRACE_MS;
  if (rotatedRecently) return issueAccess(null, null);

  logger.warn(`Refresh token reuse detected for session ${session.id}; revoking it.`);
  await authRepository.revokeSession(session.id, 'refresh_token_reuse');
  throw sessionExpired();
}

export async function logout(refreshToken) {
  if (!refreshToken) return;
  const session = await authRepository.findSessionByTokenHash(hashToken(refreshToken));
  if (session) await authRepository.revokeSession(session.id, 'logout');
}

// ─── Passwords ──────────────────────────────────────────────────────────────

/** Change password while signed in. Signs out every other device. */
export async function changePassword(currentUser, { currentPassword, newPassword }) {
  const passwordHash = await usersRepository.findPasswordHash(currentUser.id);
  if (!passwordHash) throw ApiError.notFound('User account not found.', 'USER_NOT_FOUND');

  const ok = await verifyPassword(currentPassword, passwordHash);
  if (!ok) {
    throw ApiError.validation('Your current password is incorrect.', {
      currentPassword: 'Current password is incorrect',
    });
  }

  const newHash = await hashPassword(newPassword);
  return withTransaction(async (client) => {
    await usersRepository.updatePassword(currentUser.id, newHash, { mustChangePassword: false }, client);
    await authRepository.revokeUserSessions(
      currentUser.id,
      { exceptSessionId: currentUser.sessionId, reason: 'password_changed' },
      client,
    );
    return getUserProfile(currentUser.id, client);
  });
}

/**
 * Always resolves the same way whether or not the account exists,
 * so the endpoint can't be used to discover registered users.
 */
export async function requestPasswordReset({ identifier }, meta) {
  const candidate = await usersRepository.findLoginCandidate(identifier);
  if (!candidate || !candidate.is_active) return;

  const token = generateToken(32);
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60_000);

  await withTransaction(async (client) => {
    await authRepository.invalidateOpenResetTokens(candidate.id, client);
    await authRepository.createResetToken(
      { userId: candidate.id, tokenHash: hashToken(token), expiresAt, ip: meta.ip },
      client,
    );
  });

  // Fragment (#) rather than query string: it never reaches server logs or Referer headers.
  const link = `${env.appPublicUrl}/reset-password#token=${token}`;
  try {
    await sendEmail({
      to: candidate.email,
      subject: 'Reset your DSU Help Desk password',
      text:
        `Hi ${candidate.full_name},\n\n` +
        'We received a request to reset the password for your DSU Help Desk account (Dhanalakshmi Srinivasan University).\n\n' +
        `Reset your password: ${link}\n\n` +
        `This link expires in ${env.PASSWORD_RESET_TTL_MINUTES} minutes and can be used once. ` +
        "If you didn't request this, you can ignore this email — your password won't change.",
    });
  } catch (err) {
    logger.error('Failed to send password reset email', err);
  }
}

export async function resetPassword({ token, newPassword }) {
  const newHash = await hashPassword(newPassword);
  await withTransaction(async (client) => {
    const resetToken = await authRepository.findUsableResetToken(hashToken(token), client);
    if (!resetToken) {
      throw ApiError.badRequest('This reset link is invalid or has expired. Please request a new one.', 'RESET_TOKEN_INVALID');
    }
    await usersRepository.updatePassword(resetToken.user_id, newHash, { mustChangePassword: false }, client);
    await authRepository.markResetTokenUsed(resetToken.id, client);
    await authRepository.invalidateOpenResetTokens(resetToken.user_id, client);
    await authRepository.revokeUserSessions(resetToken.user_id, { reason: 'password_reset' }, client);
  });
}
