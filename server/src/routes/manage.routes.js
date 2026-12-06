import { Router } from 'express';
import complaintsRoutes from '../modules/complaints/complaints.admin.routes.js';
import { getManageDashboard } from '../modules/dashboard/manage.dashboard.service.js';
import { manageSharedRouter } from '../modules/management/management.routes.js';
import { manageStudentsRouter } from '../modules/students/students.admin.routes.js';
import { attachScope } from '../middleware/scope.js';
import { sendSuccess } from '../utils/response.js';

/**
 * Everything under /api/manage — the shared console for Admin, Warden, Estate
 * Manager and Supervisor. The parent router authorises those roles; each
 * request carries the caller's scope (req.scope) and every query/action is
 * limited to it. Out-of-scope ids answer 404, disallowed actions 403.
 */
const router = Router();

router.get('/dashboard', attachScope, async (req, res) => {
  sendSuccess(res, await getManageDashboard(req.user, req.scope));
});
router.use('/complaints', complaintsRoutes);
router.use(manageStudentsRouter); // /students/summary (before /students/:id)
router.use(manageSharedRouter); // /supervisors, /students…, /complaint-limits

export default router;
