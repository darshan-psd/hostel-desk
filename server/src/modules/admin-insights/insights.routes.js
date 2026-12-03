import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { dateString, optionalId, paginationSchema } from '../../utils/validators.js';
import * as controller from './insights.controller.js';

// Mounted at /api/admin: dashboard, reports, feedback, audit logs, settings.
const router = Router();

const reportSchema = z.object({ from: dateString, to: dateString, hostelId: optionalId });

const feedbackSchema = z.object({
  ...paginationSchema,
  rating: z.coerce.number().int().min(1).max(5).optional(),
  staffId: optionalId,
  hostelId: optionalId,
  from: dateString,
  to: dateString,
});

const auditSchema = z.object({
  ...paginationSchema,
  adminId: optionalId,
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  search: z.string().trim().max(100).optional(),
  from: dateString,
  to: dateString,
});

const hours = z.coerce.number({ error: 'Enter hours' }).int('Use whole hours').min(1, 'At least 1 hour').max(2160, 'At most 90 days');
const settingsSchema = z
  .object({
    slaHours: z.object({ low: hours, medium: hours, high: hours, emergency: hours }).optional(),
    maxImages: z.coerce.number().int().min(0, 'Use 0 to turn photos off').max(10, 'At most 10 photos').optional(),
  })
  .refine((value) => value.slaHours || value.maxImages !== undefined, 'Nothing to update');

router.get('/dashboard', controller.dashboard);
router.get('/reports', validate({ query: reportSchema }), controller.reports);
router.get('/feedback', validate({ query: feedbackSchema }), controller.feedback);
router.get('/audit-logs', validate({ query: auditSchema }), controller.auditLogs);
router.get('/audit-logs/filters', controller.auditFilters);
router.get('/settings', controller.getSettings);
router.put('/settings', validate({ body: settingsSchema }), controller.updateSettings);

export default router;
