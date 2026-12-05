import { Router } from 'express';
import { complaintCreateLimiter } from '../../middleware/rateLimiters.js';
import { complaintImagesUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './complaints.student.controller.js';
import {
  complaintParamsSchema,
  confirmSchema,
  createComplaintSchema,
  feedbackSchema,
  listComplaintsSchema,
  reopenSchema,
  trackSchema,
} from './complaints.validation.js';

// Mounted under /api/student (student role already enforced by the parent router).
const router = Router();
const byId = validate({ params: complaintParamsSchema });

router.get('/dashboard', controller.dashboard);
router.get('/complaint-options', controller.formOptions);
router.get('/feedback', controller.feedbackOverview);

router.get('/complaints', validate({ query: listComplaintsSchema }), controller.list);
router.post('/complaints', complaintCreateLimiter, complaintImagesUpload, validate({ body: createComplaintSchema }), controller.create);
router.get('/complaints/track', validate({ query: trackSchema }), controller.track);
router.get('/complaints/:id', byId, controller.show);
router.post('/complaints/:id/reopen', byId, complaintImagesUpload, validate({ body: reopenSchema }), controller.reopen);
router.post('/complaints/:id/confirm', byId, validate({ body: confirmSchema }), controller.confirm);
router.post('/complaints/:id/feedback', byId, validate({ body: feedbackSchema }), controller.feedback);

export default router;
