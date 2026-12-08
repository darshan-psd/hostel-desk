import { Router } from 'express';
import adminsRoutes from '../modules/admins/admins.routes.js';
import insightsRoutes from '../modules/admin-insights/insights.routes.js';
import categoriesRoutes from '../modules/categories/categories.admin.routes.js';
import complaintsRoutes from '../modules/complaints/complaints.admin.routes.js';
import hostelsRoutes from '../modules/hostels/hostels.routes.js';
import { adminManagementRouter } from '../modules/management/management.routes.js';
import monthlyReportsRoutes from '../modules/monthly-reports/monthlyReports.routes.js';
import { outpassAdminRouter } from '../modules/outpass/outpass.routes.js';
import roomsRoutes from '../modules/rooms/rooms.admin.routes.js';
import staffRoutes from '../modules/staff/staff.routes.js';
import studentImportRoutes from '../modules/student-import/import.routes.js';
import studentsAdminRoutes from '../modules/students/students.admin.routes.js';

/**
 * Everything under /api/admin. The parent router has already applied
 * authenticate + authorize('admin'), so every route here is admin-only.
 */
const router = Router();

router.use('/admins', adminsRoutes);
router.use('/complaints', complaintsRoutes);
router.use('/staff', staffRoutes);
router.use('/monthly-reports', monthlyReportsRoutes);
router.use(insightsRoutes); // /dashboard, /reports, /feedback, /audit-logs, /settings
router.use(outpassAdminRouter); // /outpasses…, /schools, /mentor|hod|dean-assignments, /outpass-types, /outpass-policy
router.use('/student-imports', studentImportRoutes);
router.use(studentsAdminRoutes); // /students/summary|export|form-options|room-options|roster…, POST /students, PATCH /students/:id, /academic-departments — before /students/:id
router.use(adminManagementRouter); // /users, /departments, /state-classifications, /students…, /email-deliveries
router.use(categoriesRoutes); // /categories, /problems
router.use(hostelsRoutes); // /hostels, /blocks, /floors
router.use(roomsRoutes); // /rooms, /students, /qr-codes

export default router;
