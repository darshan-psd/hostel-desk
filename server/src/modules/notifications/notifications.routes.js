import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { booleanString, idParamSchema, paginationSchema } from '../../utils/validators.js';
import * as controller from './notifications.controller.js';

// Mounted at /api/notifications for every signed-in role; users only ever see their own.
const router = Router();

const listSchema = z.object({ ...paginationSchema, unread: booleanString });

router.get('/', validate({ query: listSchema }), controller.list);
router.get('/unread-count', controller.unreadCount);
router.post('/read-all', controller.markAllRead);
router.post('/:id/read', validate({ params: idParamSchema }), controller.markRead);

export default router;
