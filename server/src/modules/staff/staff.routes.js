import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { idParamSchema } from '../../utils/validators.js';
import * as controller from './staff.controller.js';
import {
  createStaffSchema,
  listStaffSchema,
  resetPasswordSchema,
  staffStatusSchema,
  updateStaffSchema,
} from './staff.validation.js';

// Mounted at /api/admin/staff. There is deliberately no self-registration for staff.
const router = Router();
const byId = validate({ params: idParamSchema });

router.get('/', validate({ query: listStaffSchema }), controller.list);
router.post('/', validate({ body: createStaffSchema }), controller.create);
router.get('/:id', byId, controller.show);
router.put('/:id', byId, validate({ body: updateStaffSchema }), controller.update);
router.post('/:id/status', byId, validate({ body: staffStatusSchema }), controller.setStatus);
router.post('/:id/reset-password', byId, validate({ body: resetPasswordSchema }), controller.resetPassword);

export default router;
