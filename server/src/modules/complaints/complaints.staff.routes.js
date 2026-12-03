import { Router } from 'express';
import { complaintImagesUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './complaints.staff.controller.js';
import { completeSchema, complaintParamsSchema, staffListSchema, staffRemarkSchema } from './complaints.validation.js';

// Mounted under /api/staff (staff role enforced by the parent router). Services
// restrict every query and action to complaints assigned to the signed-in staff member.
const router = Router();
const byId = validate({ params: complaintParamsSchema });

router.get('/dashboard', controller.dashboard);
router.get('/complaints', validate({ query: staffListSchema }), controller.list);
router.get('/complaints/:id', byId, controller.show);
router.post('/complaints/:id/accept', byId, controller.accept);
router.post('/complaints/:id/start', byId, controller.start);
router.post('/complaints/:id/remarks', byId, validate({ body: staffRemarkSchema }), controller.remark);
router.post('/complaints/:id/photos', byId, complaintImagesUpload, controller.uploadPhotos);
router.post('/complaints/:id/complete', byId, complaintImagesUpload, validate({ body: completeSchema }), controller.complete);

export default router;
