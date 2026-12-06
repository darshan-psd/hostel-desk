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
const limit = z.coerce.number().int().min(1, 'At least 1').max(1000).nullable().optional();
const limitRule = { dailyLimit: limit, weeklyLimit: limit, monthlyLimit: limit };
const days = (max) => z.coerce.number().int().min(0).max(max);
const settingsSchema = z
  .object({
    slaHours: z.object({ low: hours, medium: hours, high: hours, emergency: hours }).optional(),
    maxImages: z.coerce.number().int().min(0, 'Use 0 to turn photos off').max(10, 'At most 10 photos').optional(),
    autoClose: z
      .object({ enabled: z.boolean().optional(), afterVerifiedDays: days(90).optional(), afterResolvedDays: days(180).optional() })
      .strict()
      .optional(),
    reopenWindowDays: days(365).optional(),
    complaintLimits: z
      .object({
        monitoringEnabled: z.boolean().optional(),
        period: z.enum(['daily', 'weekly', 'monthly']).optional(),
        ...limitRule,
        includeClosed: z.boolean().optional(),
        countReopened: z.boolean().optional(),
        hostelRules: z.array(z.object({ hostelId: z.coerce.number().int().positive(), ...limitRule })).max(100).optional(),
        blockRules: z.array(z.object({ blockId: z.coerce.number().int().positive(), ...limitRule })).max(500).optional(),
        enforcementEnabled: z.boolean().optional(),
      })
      .strict()
      .optional(),
    reportSchedule: z
      .object({
        enabled: z.boolean().optional(),
        dayOfMonth: z.coerce.number().int().min(1).max(28, 'Use day 1–28 so every month has it').optional(),
        hour: z.coerce.number().int().min(0).max(23).optional(),
        timezone: z
          .string()
          .refine((tz) => {
            try {
              new Intl.DateTimeFormat('en-IN', { timeZone: tz });
              return true;
            } catch {
              return false;
            }
          }, 'Use an IANA timezone such as Asia/Kolkata')
          .optional(),
        emailEnabled: z.boolean().optional(),
      })
      .strict()
      .optional(),
    emailEvents: z
      .object(Object.fromEntries(['submitted', 'assigned', 'supervisor_assigned', 'resolved', 'reopened', 'escalated', 'closed'].map((k) => [k, z.boolean().optional()])))
      .strict()
      .optional(),
    studentLifecycle: z
      .object({
        graduationAlertDays: days(365).optional(),
        autoDeactivateAfterGraduation: z.boolean().optional(),
        autoDeactivateGraceDays: days(365).optional(),
      })
      .strict()
      .optional(),
    staffSpecializations: z.array(z.string().trim().min(2).max(60)).min(1).max(40).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Nothing to update');

router.get('/dashboard', controller.dashboard);
router.get('/reports', validate({ query: reportSchema }), controller.reports);
router.get('/feedback', validate({ query: feedbackSchema }), controller.feedback);
router.get('/audit-logs', validate({ query: auditSchema }), controller.auditLogs);
router.get('/audit-logs/filters', controller.auditFilters);
router.get('/settings', controller.getSettings);
router.put('/settings', validate({ body: settingsSchema }), controller.updateSettings);

export default router;
