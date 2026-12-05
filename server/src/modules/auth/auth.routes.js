import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { validate } from '../../middleware/validate.js';
import { loginLimiter, refreshLimiter, sensitiveActionLimiter } from '../../middleware/rateLimiters.js';
import * as controller from './auth.controller.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from './auth.validation.js';

const router = Router();

router.post('/login', loginLimiter, validate({ body: loginSchema }), controller.login);
router.post('/refresh', refreshLimiter, controller.refresh);
router.post('/logout', controller.logout);

router.get('/me', authenticate, controller.me);
router.post('/change-password', authenticate, validate({ body: changePasswordSchema }), controller.changePassword);

router.post('/forgot-password', sensitiveActionLimiter, validate({ body: forgotPasswordSchema }), controller.forgotPassword);
router.post('/reset-password', sensitiveActionLimiter, validate({ body: resetPasswordSchema }), controller.resetPassword);

export default router;
