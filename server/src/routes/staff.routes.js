import { Router } from 'express';
import staffComplaintRoutes from '../modules/complaints/complaints.staff.routes.js';

/**
 * Everything under /api/staff. The parent router has already applied
 * authenticate + authorize('staff'); services only ever return complaints
 * assigned to the signed-in staff member.
 */
const router = Router();

router.use(staffComplaintRoutes);

export default router;
