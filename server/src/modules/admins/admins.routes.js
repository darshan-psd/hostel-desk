import { Router } from 'express';
import * as controller from './admins.controller.js';

// Mounted under /api/admin/admins — the admin role gate is applied by the parent router.
const router = Router();

router.get('/', controller.list);

export default router;
