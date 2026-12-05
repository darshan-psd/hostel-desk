import { loadScope } from '../modules/access/scope.js';

/**
 * Loads the signed-in manager's data scope (hostels / departments / supervised
 * complaints) into req.scope. Must run after authenticate + authorize.
 */
export async function attachScope(req, _res, next) {
  req.scope = await loadScope(req.user);
  next();
}
