import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

function limiter({ windowMinutes, limit, code, message, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => !env.RATE_LIMIT_ENABLED,
    handler: (_req, res, _next, options) => {
      res.status(options.statusCode).json({ success: false, error: { code, message } });
    },
  });
}

/** Broad safety net for the whole API. */
export const apiLimiter = limiter({
  windowMinutes: 1,
  limit: 300,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please slow down and try again shortly.',
});

/** Brute-force protection for sign-in; only failed attempts count. */
export const loginLimiter = limiter({
  windowMinutes: 15,
  limit: 10,
  skipSuccessfulRequests: true,
  code: 'TOO_MANY_LOGIN_ATTEMPTS',
  message: 'Too many sign-in attempts from this device. Please wait 15 minutes and try again.',
});

export const refreshLimiter = limiter({
  windowMinutes: 15,
  limit: 120,
  code: 'RATE_LIMITED',
  message: 'Too many session refreshes. Please try again later.',
});

/** Public QR look-ups (tokens are unguessable; this just curbs scraping). */
export const qrLookupLimiter = limiter({
  windowMinutes: 15,
  limit: 60,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please wait a few minutes and scan the QR code again.',
});

/** Registration steps that send email or check codes. */
export const registrationLimiter = limiter({
  windowMinutes: 15,
  limit: 30,
  code: 'RATE_LIMITED',
  message: 'Too many registration attempts from this device. Please wait 15 minutes and try again.',
});

/** Complaint submission (uploads are expensive). */
export const complaintCreateLimiter = limiter({
  windowMinutes: 60,
  limit: 30,
  code: 'RATE_LIMITED',
  message: "You've submitted a lot of complaints in a short time. Please wait a while before submitting more.",
});

/** Forgot / reset password and other email-sending endpoints. */
export const sensitiveActionLimiter = limiter({
  windowMinutes: 60,
  limit: 8,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please wait a while before trying again.',
});

/** PDF generation, previews and report emails (CPU / mail heavy). */
export const reportLimiter = limiter({
  windowMinutes: 15,
  limit: 30,
  code: 'RATE_LIMITED',
  message: 'Too many report requests. Please wait a few minutes and try again.',
});

/** Student import uploads, confirmations and exports (CPU heavy, bulk data). */
export const studentImportLimiter = limiter({
  windowMinutes: 15,
  limit: 40,
  code: 'RATE_LIMITED',
  message: 'Too many import or export requests. Please wait a few minutes and try again.',
});

/** Outpass drafts and submissions (uploads, notifications). */
export const outpassSubmitLimiter = limiter({
  windowMinutes: 60,
  limit: 40,
  code: 'RATE_LIMITED',
  message: "You've saved a lot of applications in a short time. Please wait a while and try again.",
});
