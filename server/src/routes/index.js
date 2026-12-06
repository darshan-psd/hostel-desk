import { Router } from 'express';
import { CONSOLE_ROLES, ROLES } from '../constants/roles.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import authRoutes from '../modules/auth/auth.routes.js';
import filesRoutes from '../modules/files/files.routes.js';
import healthRoutes from '../modules/health/health.routes.js';
import notificationsRoutes from '../modules/notifications/notifications.routes.js';
import analyticsRoutes from '../modules/analytics/analytics.routes.js';
import registrationRoutes from '../modules/registration/registration.routes.js';
import adminRoutes from './admin.routes.js';
import manageRoutes from './manage.routes.js';
import staffRoutes from './staff.routes.js';
import studentRoutes from './student.routes.js';

/**
 * API surface:
 *   /api/health            public
 *   /api/auth/*            public sign-in endpoints + authenticated /me, /change-password
 *   /api/registration/*    public QR registration (room look-up, verification, account creation)
 *   /api/files/*           signed, expiring links to protected files
 *   /api/notifications/*   any signed-in user — their own notifications only
 *   /api/admin/*           admin only           (role enforced here, at the router level)
 *   /api/manage/*          admin, warden, estate manager, supervisor — scoped to their hostels/departments
 *   /api/reports/*         Reports & Analytics — console roles (scoped) + staff (own performance only)
 *   /api/student/*         student only
 *   /api/staff/*           maintenance staff only
 */
const router = Router();

// API responses can contain personal data — never let browsers or proxies cache them.
// (Signed file responses override this with their own short private cache.)
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/registration', registrationRoutes);
router.use('/files', filesRoutes);
router.use('/notifications', authenticate, authorize(), notificationsRoutes);
router.use('/admin', authenticate, authorize(ROLES.ADMIN), adminRoutes);
router.use('/manage', authenticate, authorize(...CONSOLE_ROLES), manageRoutes);
router.use('/reports', authenticate, authorize(...CONSOLE_ROLES, ROLES.STAFF), analyticsRoutes);
router.use('/student', authenticate, authorize(ROLES.STUDENT), studentRoutes);
router.use('/staff', authenticate, authorize(ROLES.STAFF), staffRoutes);

export default router;
