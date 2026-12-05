import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import * as controller from './students.controller.js';
import { linkRoomSchema, updateProfileSchema } from './students.validation.js';

// Mounted under /api/student (student role already enforced by the parent router).
const router = Router();

router.patch('/profile', validate({ body: updateProfileSchema }), controller.updateProfile);
router.post('/room/link', validate({ body: linkRoomSchema }), controller.linkRoom);

export default router;
