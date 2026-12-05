import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import * as controller from './files.controller.js';

/**
 * Signed, expiring file links (mounted at /api/files). Access was checked when
 * the link was issued; the HMAC signature proves that. No session is needed,
 * which lets plain <img> tags display protected images.
 */
const router = Router();

const paramsSchema = z.object({ id: z.coerce.number().int().positive() });

router.get('/complaint-images/:id', validate({ params: paramsSchema }), controller.complaintImage);

export default router;
