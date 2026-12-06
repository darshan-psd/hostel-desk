import { Router } from 'express';
import { z } from 'zod';
import { CONSOLE_ROLES, ROLES } from '../../constants/roles.js';
import { authorize } from '../../middleware/authorize.js';
import { reportLimiter } from '../../middleware/rateLimiters.js';
import { attachScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { toCsv } from '../../utils/csv.js';
import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendNoContent, sendSuccess } from '../../utils/response.js';
import { emailSchema, idParamSchema, paginationSchema } from '../../utils/validators.js';
import { filterShape } from './analytics.filters.js';
import { REPORT_TYPES, requestReport } from './analytics.jobs.js';
import * as reports from './analytics.reports.service.js';
import * as analytics from './analytics.service.js';
import { getStudentAnalytics } from './analytics.students.js';

/**
 * /api/reports — Reports & Analytics. The parent router authenticates and
 * admits the console roles + maintenance staff; access is narrowed here:
 *
 *   analytics (dashboard, complaints, hostels, maintenance, feedback, options)  admin, warden, estate manager, supervisor (scoped)
 *   staff performance                                                         + maintenance staff (own data only)
 *   generate / history / download                                             console roles (non-admins: own reports only)
 *   send, retry, delete, schedules, delivery logs, email test, settings       admin only
 *
 * Static paths are registered before /:id so they never match as an id.
 */
const router = Router();
router.use(attachScope);

const consoleOnly = authorize(...CONSOLE_ROLES);
const adminOnly = authorize(ROLES.ADMIN);
const byId = validate({ params: idParamSchema });
const filters = z.object(filterShape);
const listQuery = filters.extend({
  ...paginationSchema,
  search: z.string().max(100).optional(),
  sort: z.enum(['created', 'ticket', 'priority', 'status', 'hostel', 'category', 'resolution', 'response']).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  escalated: z.enum(['true', 'false']).optional(),
});
const recipientsSchema = z.object({
  to: z.array(emailSchema).max(25).default([]),
  cc: z.array(emailSchema).max(25).default([]),
  bcc: z.array(emailSchema).max(25).default([]),
});
const q = (req) => req.validated.query;

// ─── Analytics ──────────────────────────────────────────────────────────────

router.get('/options', consoleOnly, async (req, res) => sendSuccess(res, await analytics.getFilterOptions(req.scope)));
router.get('/options/rooms', consoleOnly, validate({ query: z.object({ floorId: z.coerce.number().int().positive() }) }), async (req, res) =>
  sendSuccess(res, await analytics.getRoomOptions(req.scope, q(req).floorId)));

router.get('/dashboard', consoleOnly, validate({ query: filters.extend({ fresh: z.enum(['1', 'true']).optional() }) }), async (req, res) =>
  sendSuccess(res, await analytics.getDashboard(q(req), req.scope, { fresh: Boolean(q(req).fresh) })));

router.get('/complaints/export', consoleOnly, reportLimiter, validate({ query: listQuery }), async (req, res) => {
  const { items } = await analytics.getComplaintReport(q(req), req.scope, { all: true });
  const csv = toCsv(
    ['Ticket', 'Student', 'Hostel', 'Block', 'Floor', 'Room', 'Category', 'Problem', 'Priority', 'Status', 'Assigned staff', 'Created', 'First response',
      'Resolved', 'Response (h)', 'Resolution (h)', 'Escalation level', 'Overdue', 'Rating'],
    items.map((r) => [r.ticket_id, r.student_name, r.hostel_name, r.block_name, r.floor_number, r.room_number, r.category_name, r.problem, r.priority, r.status,
      r.staff_name ?? '', r.created_at?.toISOString?.() ?? r.created_at, r.first_response_at?.toISOString?.() ?? '', r.resolved_at?.toISOString?.() ?? '',
      r.response_hours ?? '', r.resolution_hours ?? '', r.escalation_level, r.is_overdue ? 'Yes' : 'No', r.rating ?? '']),
  );
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="DSU_Complaint_Report.csv"').send(`﻿${csv}`);
});
router.get('/complaints', consoleOnly, validate({ query: listQuery }), async (req, res) => {
  const { items, meta, summary, period } = await analytics.getComplaintReport(q(req), req.scope);
  sendSuccess(res, { items, summary, period }, { meta });
});
router.get('/hostels', consoleOnly, validate({ query: filters.extend({ level: z.enum(['hostel', 'block', 'floor', 'room']).default('hostel') }) }), async (req, res) =>
  sendSuccess(res, await analytics.getHostelReport(q(req), req.scope)));
router.get('/maintenance', consoleOnly, validate({ query: filters }), async (req, res) => sendSuccess(res, await analytics.getMaintenanceReport(q(req), req.scope)));
router.get('/staff', validate({ query: filters }), async (req, res) => sendSuccess(res, await analytics.getStaffReport(q(req), req.scope)));
router.get('/students', consoleOnly, validate({ query: filters }), async (req, res) => sendSuccess(res, await getStudentAnalytics(q(req), req.scope)));
router.get('/feedback', consoleOnly, validate({ query: filters }), async (req, res) => sendSuccess(res, await analytics.getFeedbackReport(q(req), req.scope)));

// ─── Generation & history ───────────────────────────────────────────────────

const generateSchema = z.object({
  reportType: z.enum(REPORT_TYPES),
  filters: filters.default({}),
  options: z.object({ includeCharts: z.boolean(), includeDetails: z.boolean(), includeStaff: z.boolean(), includeFeedback: z.boolean() }).partial().default({}),
  recipients: recipientsSchema.optional(),
});
router.post('/generate', consoleOnly, reportLimiter, validate({ body: generateSchema }), async (req, res) => {
  if (req.body.recipients && req.user.role !== ROLES.ADMIN) delete req.body.recipients; // only admins email reports
  const report = await requestReport(actorFrom(req), req.scope, req.body);
  sendCreated(res, { id: report.id, status: report.status }, { message: 'Report submitted for generation. It will appear in Report History shortly.' });
});

const historyQuery = z.object({
  ...paginationSchema,
  status: z.enum(['queued', 'generating', 'generated', 'sending', 'sent', 'failed']).optional(),
  reportType: z.enum(REPORT_TYPES).optional(),
  method: z.enum(['scheduled', 'manual']).optional(),
});
router.get('/history', consoleOnly, validate({ query: historyQuery }), async (req, res) => {
  const { items, meta } = await reports.listHistory(actorFrom(req), q(req));
  sendSuccess(res, items, { meta });
});

// ─── Admin: schedules, delivery logs, email, settings ──────────────────────

const scheduleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  frequency: z.enum(['weekly', 'monthly', 'yearly']),
  config: z.object({
    dayOfWeek: z.number().int().min(1).max(7).optional(),
    dayOfMonth: z.number().int().min(1).max(28).optional(),
    month: z.number().int().min(1).max(12).optional(),
    hour: z.number().int().min(0).max(23).optional(),
    minute: z.number().int().min(0).max(59).optional(),
  }).default({}),
  timezone: z.string().min(3).max(64).optional(),
  reportType: z.enum(REPORT_TYPES).default('management'),
  filters: z.object({ hostelId: filterShape.hostelId, categoryId: filterShape.categoryId }).default({}),
  recipients: recipientsSchema.optional(),
  options: z.object({
    includeCharts: z.boolean(), includeDetails: z.boolean(), includeStaff: z.boolean(), includeFeedback: z.boolean(),
    subject: z.string().max(200), message: z.string().max(2000),
  }).partial().default({}),
  enabled: z.boolean().default(false),
});

router.get('/schedules', adminOnly, async (_req, res) => sendSuccess(res, await reports.listSchedules()));
router.post('/schedules', adminOnly, validate({ body: scheduleSchema }), async (req, res) =>
  sendCreated(res, await reports.saveSchedule(actorFrom(req), null, req.body), { message: 'Report scheduled successfully.' }));
router.patch('/schedules/:id', adminOnly, byId, validate({ body: scheduleSchema.partial() }), async (req, res) => {
  const body = Object.fromEntries(Object.entries(req.body).filter(([k]) => k in req.body && req.body[k] !== undefined));
  sendSuccess(res, await reports.saveSchedule(actorFrom(req), req.validated.params.id, body), { message: 'Email settings updated successfully.' });
});
router.delete('/schedules/:id', adminOnly, byId, async (req, res) => {
  await reports.deleteSchedule(actorFrom(req), req.validated.params.id);
  sendNoContent(res);
});
router.post('/schedules/:id/run', adminOnly, reportLimiter, byId, async (req, res) =>
  sendCreated(res, await reports.runScheduleNow(actorFrom(req), req.validated.params.id), { message: 'Report submitted for email delivery.' }));
router.get('/schedules/:id/preview', adminOnly, reportLimiter, byId, validate({ query: z.object({ download: z.enum(['1', 'true']).optional() }) }), async (req, res) => {
  const { pdf, fileName } = await reports.previewSchedule(actorFrom(req), req.validated.params.id);
  res.set('Content-Type', 'application/pdf')
    .set('Content-Disposition', `${q(req).download ? 'attachment' : 'inline'}; filename="${fileName}"`)
    .send(pdf);
});

router.get('/delivery-logs', adminOnly, validate({
  query: z.object({ ...paginationSchema, reportId: z.coerce.number().int().positive().optional(), status: z.enum(['pending', 'accepted', 'skipped', 'failed']).optional() }),
}), async (req, res) => {
  const { items, meta } = await reports.listDeliveryLogs(q(req));
  sendSuccess(res, items, { meta });
});

router.post('/email/test', adminOnly, reportLimiter, validate({ body: z.object({ to: emailSchema, scheduleId: z.number().int().positive().optional() }) }), async (req, res) =>
  sendSuccess(res, await reports.sendTestEmail(actorFrom(req), req.body), { message: 'Test email submitted successfully.' }));

const settingsSchema = z.object({
  retentionDays: z.number().int().min(7).max(3650),
  attention: z.object({
    minResolutionRate: z.number().min(0).max(100), maxOverdue: z.number().int().min(1).max(1000),
    maxAvgResolutionHours: z.number().min(1).max(10_000), minSatisfaction: z.number().min(1).max(5),
  }).partial(),
  recurring: z.object({ minCount: z.number().int().min(2).max(50), level: z.enum(['room', 'block']) }).partial(),
  jobTimeoutMinutes: z.number().int().min(1).max(60),
  maxAttempts: z.number().int().min(1).max(10),
}).partial();
router.get('/settings', adminOnly, async (_req, res) => sendSuccess(res, await reports.getSettings()));
router.put('/settings', adminOnly, validate({ body: settingsSchema }), async (req, res) =>
  sendSuccess(res, await reports.updateSettings(actorFrom(req), req.body), { message: 'Report settings updated successfully.' }));

// ─── Single report (dynamic id last) ────────────────────────────────────────

router.get('/:id', consoleOnly, byId, async (req, res) => sendSuccess(res, await reports.getReport(actorFrom(req), req.validated.params.id)));
router.get('/:id/download', consoleOnly, byId, async (req, res) => {
  const { stream, fileName, size } = await reports.openDownload(actorFrom(req), req.validated.params.id);
  res.set('Content-Type', 'application/pdf').set('Content-Disposition', `attachment; filename="${fileName}"`);
  if (size) res.set('Content-Length', String(size));
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});
router.post('/:id/send', adminOnly, reportLimiter, byId, validate({ body: z.object({ recipients: recipientsSchema }) }), async (req, res) =>
  sendSuccess(res, await reports.sendReport(actorFrom(req), req.validated.params.id, req.body.recipients), { message: 'Report submitted for email delivery.' }));
router.post('/:id/retry', adminOnly, byId, async (req, res) =>
  sendSuccess(res, await reports.retryReport(actorFrom(req), req.validated.params.id), { message: 'Retry queued.' }));
router.delete('/:id', adminOnly, byId, async (req, res) => {
  await reports.deleteReport(actorFrom(req), req.validated.params.id);
  sendNoContent(res);
});

export default router;
