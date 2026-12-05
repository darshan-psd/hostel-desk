import { Router } from 'express';
import studentComplaintRoutes from '../modules/complaints/complaints.student.routes.js';
import studentRoutes from '../modules/students/students.routes.js';

/**
 * Everything under /api/student. The parent router has already applied
 * authenticate + authorize('student'); services additionally scope every
 * query to the signed-in student, so one student can never read another's data.
 */
const router = Router();

router.use(studentRoutes);
router.use(studentComplaintRoutes);

export default router;
