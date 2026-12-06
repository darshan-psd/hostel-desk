import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { emailSchema, idParamSchema, optionalId, optionalText, paginationSchema, patchText, requiredText } from '../../utils/validators.js';
import * as service from './monthlyReports.service.js';

/**
 * Mounted at /api/admin/monthly-reports (admin only):
 *   GET    /                      generated reports (newest first)
 *   GET    /preview?from&to       compute without saving
 *   POST   /                      generate a report for a range (optionally email it)
 *   GET    /recipients            management recipients (CRUD below)
 *   GET    /:id                   report data + delivery and download history
 *   GET    /:id/download?format   pdf | csv (recorded in download history)
 *   POST   /:id/email             send (again) to admins + recipients
 *   POST   /:id/deliveries/:deliveryId/retry
 */
const router = Router();
const date = z.string({ error: 'Choose a date' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const rangeSchema = z.object({ from: date, to: date, hostelId: optionalId });
const byId = validate({ params: idParamSchema });

router.get('/', validate({ query: z.object(paginationSchema) }), async (req, res) => {
  const { items, meta } = await service.listReports(req.validated.query);
  sendSuccess(res, items, { meta });
});

router.get('/preview', validate({ query: rangeSchema }), async (req, res) => {
  sendSuccess(res, await service.previewReport(req.validated.query));
});

router.post('/', validate({ body: rangeSchema.extend({ sendEmail: z.boolean().optional() }) }), async (req, res) => {
  const report = await service.generateManualReport(actorFrom(req), req.body);
  sendCreated(res, report, { message: `Report for ${report.periodLabel} generated${req.body.sendEmail ? ' and queued for email' : ''}.` });
});

const recipientSchema = z.object({
  email: emailSchema,
  fullName: requiredText('the name', 2, 120),
  designation: optionalText(80),
  isActive: z.boolean().default(true),
});
const recipientPatch = z.object({
  email: emailSchema.optional(),
  fullName: requiredText('the name', 2, 120).optional(),
  designation: patchText(80),
  isActive: z.boolean().optional(),
});

router.get('/recipients', async (_req, res) => sendSuccess(res, await service.listRecipients()));
router.post('/recipients', validate({ body: recipientSchema }), async (req, res) => {
  sendCreated(res, await service.createRecipient(actorFrom(req), req.body), { message: 'Recipient added.' });
});
router.patch('/recipients/:id', byId, validate({ body: recipientPatch }), async (req, res) => {
  sendSuccess(res, await service.updateRecipient(actorFrom(req), req.validated.params.id, req.body), { message: 'Recipient updated.' });
});
router.delete('/recipients/:id', byId, async (req, res) => {
  await service.deleteRecipient(actorFrom(req), req.validated.params.id);
  sendSuccess(res, null, { message: 'Recipient removed.' });
});

router.get('/:id', byId, async (req, res) => sendSuccess(res, await service.getReport(req.validated.params.id)));

router.get('/:id/download', byId, validate({ query: z.object({ format: z.enum(['pdf', 'csv']).default('pdf') }) }), async (req, res) => {
  const file = await service.downloadReport(actorFrom(req), req.validated.params.id, req.validated.query.format);
  res.set('Content-Type', file.contentType);
  res.set('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.body);
});

router.post('/:id/email', byId, async (req, res) => {
  const result = await service.queueReportEmail(actorFrom(req), req.validated.params.id);
  sendSuccess(res, result, { message: `Report queued for ${result.queued} recipient(s).` });
});

router.post(
  '/:id/deliveries/:deliveryId/retry',
  validate({ params: z.object({ id: z.coerce.number().int().positive(), deliveryId: z.coerce.number().int().positive() }) }),
  async (req, res) => {
    const { id, deliveryId } = req.validated.params;
    sendSuccess(res, await service.retryReportDelivery(actorFrom(req), id, deliveryId), { message: 'Delivery queued again.' });
  },
);

export default router;
