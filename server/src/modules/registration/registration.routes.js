import { Router } from 'express';
import { qrLookupLimiter, registrationLimiter } from '../../middleware/rateLimiters.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './registration.controller.js';
import {
  completeRegistrationSchema,
  qrParamsSchema,
  resendSchema,
  startRegistrationSchema,
} from './registration.validation.js';

// Public — mounted at /api/registration.
const router = Router();

router.get('/qr/:token', qrLookupLimiter, validate({ params: qrParamsSchema }), controller.resolveQr);
router.get('/hostel-qr/:token', qrLookupLimiter, validate({ params: qrParamsSchema }), controller.resolveHostelQr);
router.post('/start', registrationLimiter, validate({ body: startRegistrationSchema }), controller.start);
router.post('/resend', registrationLimiter, validate({ body: resendSchema }), controller.resend);
router.post('/complete', registrationLimiter, validate({ body: completeRegistrationSchema }), controller.complete);

export default router;
