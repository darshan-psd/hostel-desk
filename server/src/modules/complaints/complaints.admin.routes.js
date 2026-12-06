import { Router } from 'express';
import { attachScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './complaints.admin.controller.js';
import {
  adminRemarkSchema,
  assignSchema,
  complaintParamsSchema,
  forwardSchema,
  listComplaintsSchema,
  noteSchema,
  prioritySchema,
  reasonSchema,
  reworkSchema,
} from './complaints.validation.js';

/**
 * Complaint console. Mounted at /api/admin/complaints (admin) and
 * /api/manage/complaints (admin, warden, estate manager, supervisor). The
 * parent router enforces the role; the caller's scope limits what is listed
 * and acted on, and the workflow decides which actions each role may take
 * (403 otherwise).
 */
const router = Router();
const byId = validate({ params: complaintParamsSchema });
const body = (schema) => validate({ body: schema });

router.use(attachScope);
router.get('/', validate({ query: listComplaintsSchema }), controller.list);
router.get('/lookups', controller.lookups);
router.get('/:id', byId, controller.show);
router.post('/:id/review', byId, body(noteSchema), controller.review);
router.post('/:id/forward', byId, body(forwardSchema), controller.forward);
router.post('/:id/assign', byId, body(assignSchema), controller.assign);
router.post('/:id/priority', byId, body(prioritySchema), controller.priority);
router.post('/:id/remarks', byId, body(adminRemarkSchema), controller.remark);
router.post('/:id/approve', byId, body(noteSchema), controller.approve);
router.post('/:id/rework', byId, body(reworkSchema), controller.rework);
router.post('/:id/close', byId, body(noteSchema), controller.close);
router.post('/:id/escalate', byId, body(reasonSchema), controller.escalate);
router.post('/:id/reject', byId, body(reasonSchema), controller.reject);
router.post('/:id/cancel', byId, body(reasonSchema), controller.cancel);
router.post('/:id/reopen', byId, body(reasonSchema), controller.reopen);

export default router;
