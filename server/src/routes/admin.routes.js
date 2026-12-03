import { Router } from 'express';
import adminsRoutes from '../modules/admins/admins.routes.js';
import insightsRoutes from '../modules/admin-insights/insights.routes.js';
import categoriesRoutes from '../modules/categories/categories.admin.routes.js';
import complaintsRoutes from '../modules/complaints/complaints.admin.routes.js';
import hostelsRoutes from '../modules/hostels/hostels.routes.js';
import roomsRoutes from '../modules/rooms/rooms.admin.routes.js';
import staffRoutes from '../modules/staff/staff.routes.js';

/**
 * Everything under /api/admin. The parent router has already applied
 * authenticate + authorize('admin'), so every route here is admin-only.
 */
const router = Router();

router.use('/admins', adminsRoutes);
router.use('/complaints', complaintsRoutes);
router.use('/staff', staffRoutes);
router.use(insightsRoutes); // /dashboard, /reports, /feedback, /audit-logs, /settings
router.use(categoriesRoutes); // /categories, /problems
router.use(hostelsRoutes); // /hostels, /blocks, /floors
router.use(roomsRoutes); // /rooms, /students, /qr-codes

export default router;
