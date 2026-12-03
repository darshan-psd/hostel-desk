import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { findActiveSessionUser } from '../modules/auth/auth.repository.js';

/**
 * Verifies the Bearer access token AND that its session is still live in the
 * database, so logout, password changes and account deactivation take effect
 * immediately rather than when the JWT expires.
 *
 * Sets `req.user = { id, role, fullName, email, mustChangePassword, sessionId }`.
 */
export async function authenticate(req, _res, next) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw ApiError.unauthorized('Please sign in to continue.', 'AUTH_REQUIRED');
  }

  let claims;
  try {
    claims = verifyAccessToken(token);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Your session has expired.', 'TOKEN_EXPIRED');
    }
    throw ApiError.unauthorized('Invalid authentication token.', 'INVALID_TOKEN');
  }

  const user = await findActiveSessionUser(claims.userId, claims.sessionId);
  if (!user || user.role !== claims.role) {
    throw ApiError.unauthorized('Your session is no longer valid. Please sign in again.', 'SESSION_INVALID');
  }
  if (!user.is_active) {
    throw ApiError.forbidden('Your account has been deactivated. Please contact the hostel office.', 'ACCOUNT_DISABLED');
  }

  req.user = {
    id: user.id,
    role: user.role,
    fullName: user.full_name,
    email: user.email,
    mustChangePassword: user.must_change_password,
    sessionId: claims.sessionId,
  };
  next();
}
