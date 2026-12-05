import { ApiError } from '../utils/ApiError.js';

/**
 * Role gate. Must run after `authenticate`.
 * Also blocks every protected endpoint until a required password change is done
 * (the auth module's /me, /change-password and /logout stay reachable).
 *
 * @param {...string} roles allowed roles; none = any signed-in user
 */
export function authorize(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      throw ApiError.unauthorized('Please sign in to continue.', 'AUTH_REQUIRED');
    }
    if (req.user.mustChangePassword) {
      throw ApiError.forbidden('Please set a new password before continuing.', 'PASSWORD_CHANGE_REQUIRED');
    }
    if (roles.length > 0 && !roles.includes(req.user.role)) {
      throw ApiError.forbidden('You do not have permission to access this resource.', 'FORBIDDEN');
    }
    next();
  };
}
