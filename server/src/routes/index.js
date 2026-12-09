import { Router } from 'express';
import { ACADEMIC_ROLES, CONSOLE_ROLES, ROLES } from '../constants/roles.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import authRoutes from '../modules/auth/auth.routes.js';
import filesRoutes from '../modules/files/files.routes.js';
import healthRoutes from '../modules/health/health.routes.js';
import notificationsRoutes from '../modules/notifications/notifications.routes.js';
import { deanRouter, hodRouter, adRouter, mentorRouter, outpassRouter, wardenRouter } from '../modules/outpass/outpass.routes.js';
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
 *   /api/outpasses/*       student: own outpasses; single records and files for every outpass role, by visibility
 *   /api/mentor|hod|ad|dean/* outpass approvers — applications that reached them
 *   /api/warden/*          wardens — approved outpasses of their hostels, read and acknowledge only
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
router.use('/outpasses', authenticate, authorize(ROLES.STUDENT, ...ACADEMIC_ROLES, ROLES.WARDEN, ROLES.ADMIN), outpassRouter);
router.use('/mentor', authenticate, authorize(ROLES.MENTOR), mentorRouter);
router.use('/hod', authenticate, authorize(ROLES.HOD), hodRouter);
router.use('/ad', authenticate, authorize(ROLES.AD), adRouter);
router.use('/dean', authenticate, authorize(ROLES.DEAN), deanRouter);
router.use('/warden', authenticate, authorize(ROLES.WARDEN), wardenRouter);

export default router;
