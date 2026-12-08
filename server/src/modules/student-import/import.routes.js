import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { studentImportLimiter } from '../../middleware/rateLimiters.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { sendCsv, toCsv } from '../../utils/csv.js';
import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { paginationSchema } from '../../utils/validators.js';
import { FIELDS, SENSITIVE_FIELDS } from './import.fields.js';
import * as service from './import.service.js';
import { buildTemplate } from './import.template.js';

/**
 * Student bulk import, mounted at /api/admin/student-imports (admin only).
 * Static paths come before /:id.
 */
const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: service.HARD_MAX_FILE_MB * 1024 * 1024, files: 1, fields: 5, parts: 6 },
}).single('file');

function receiveFile(req, res, next) {
  upload(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new ApiError(422, `The file is larger than ${service.HARD_MAX_FILE_MB} MB.`, { code: 'FILE_TOO_LARGE', details: { fields: { file: 'File too large' } } }));
    if (err) return next(ApiError.validation('The upload could not be read.', { file: 'Upload one file in the "file" field' }));
    return next();
  });
}

const idParams = z.object({ id: z.uuid('Invalid import id') });
const rowParams = idParams.extend({ rowId: z.coerce.number().int().positive() });
const fields = FIELDS.map((f) => f.key);
const sid = (req) => req.validated.params.id;
const dl = (name) => name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 60);

router.get('/template', validate({ query: z.object({ samples: z.enum(['true', 'false']).optional() }) }), async (req, res) => {
  const withSamples = req.validated.query.samples !== 'false';
  const buffer = await buildTemplate({ withSamples });
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="DSU_Student_Import_Template${withSamples ? '_with_examples' : ''}.xlsx"`);
  res.set('Cache-Control', 'no-store');
  res.send(buffer);
});
router.get('/fields', (req, res) => sendSuccess(res, FIELDS.map(({ key, label, required, aliases }) => ({ key, label, required: Boolean(required), aliases }))));
router.get('/settings', async (req, res) => sendSuccess(res, await service.getImportSettings()));
router.put('/settings', validate({
  body: z.object({
    maxFileMb: z.number().int().min(1).max(service.HARD_MAX_FILE_MB).optional(),
    maxRows: z.number().int().min(10).max(service.HARD_MAX_ROWS).optional(),
    sessionHours: z.number().int().min(1).max(168).optional(),
    retentionDays: z.number().int().min(7).max(3650).optional(),
    rollNumberIsRegisterNumber: z.boolean().optional(),
    requireRoom: z.boolean().optional(),
    graduationMonthDay: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use MM-DD').optional(),
    hostelAliases: z.record(z.string().trim().min(1).max(60), z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/)).optional(),
  }).strict(),
}), async (req, res) => sendSuccess(res, await service.updateImportSettings(actorFrom(req), req.validated.body), { message: 'Import settings saved.' }));

router.get('/', validate({ query: z.object({ ...paginationSchema, status: z.string().max(40).optional() }) }), async (req, res) => {
  const { items, meta } = await service.listSessions(req.validated.query);
  sendSuccess(res, items, { meta });
});
router.post('/', studentImportLimiter, receiveFile, async (req, res) => {
  sendCreated(res, await service.createSession(actorFrom(req), req.file), { message: 'File uploaded. Check the column mapping.' });
});

router.get('/:id', validate({ params: idParams }), async (req, res) => sendSuccess(res, await service.getSession(sid(req))));
router.post('/:id/sheet', validate({ params: idParams, body: z.object({ sheetName: z.string().min(1).max(100), headerRow: z.number().int().min(1).max(1000).optional() }) }),
  async (req, res) => sendSuccess(res, await service.selectSheet(actorFrom(req), sid(req), req.validated.body)));
router.post('/:id/mapping', validate({
  params: idParams,
  body: z.object({
    choices: z.array(z.object({ index: z.number().int().min(0).max(500), field: z.enum(fields).nullable().optional(), ignore: z.boolean().optional() })).max(500).default([]),
    duplicateMode: z.enum(['skip', 'update', 'strict_new']).optional(),
  }),
}), async (req, res) => sendSuccess(res, await service.saveMapping(actorFrom(req), sid(req), req.validated.body)));
router.post('/:id/validate', validate({ params: idParams }), async (req, res) => sendSuccess(res, await service.validateSession(sid(req))));
router.get('/:id/rows', validate({ params: idParams, query: z.object({ ...paginationSchema, status: z.string().max(80).optional(), search: z.string().trim().max(100).optional() }) }),
  async (req, res) => {
    const { items, meta } = await service.listRows(sid(req), req.validated.query);
    sendSuccess(res, items, { meta });
  });
router.patch('/:id/rows/:rowId', validate({
  params: rowParams,
  body: z.object({
    overrides: z.partialRecord(z.enum(fields), z.union([z.string().max(255), z.number(), z.null()])).optional(),
    excluded: z.boolean().optional(),
    approve: z.partialRecord(z.enum(SENSITIVE_FIELDS), z.boolean()).optional(),
  }).strict(),
}), async (req, res) => sendSuccess(res, await service.updateRow(actorFrom(req), sid(req), req.validated.params.rowId, req.validated.body)));
router.post('/:id/rows/:rowId/reset', validate({ params: rowParams }), async (req, res) => sendSuccess(res, await service.resetRow(actorFrom(req), sid(req), req.validated.params.rowId)));
router.post('/:id/confirm', studentImportLimiter, validate({
  params: idParams,
  body: z.object({ importMode: z.enum(['strict', 'valid_only']).default('strict'), idempotencyKey: z.string().min(8).max(100).optional(), confirm: z.literal(true) }),
}), async (req, res) => sendSuccess(res, await service.confirmImport(actorFrom(req), sid(req), req.validated.body), { status: 202, message: 'Import started.' }));
router.get('/:id/status', validate({ params: idParams }), async (req, res) => {
  const s = await service.getSession(sid(req));
  sendSuccess(res, { id: s.id, status: s.status, counts: s.counts, errorMessage: s.errorMessage, finishedAt: s.finishedAt });
});
router.post('/:id/cancel', validate({ params: idParams }), async (req, res) => sendSuccess(res, await service.cancelImport(actorFrom(req), sid(req))));
router.post('/:id/retry', validate({ params: idParams }), async (req, res) => sendSuccess(res, await service.retryImport(actorFrom(req), sid(req))));
router.post('/:id/rollback', validate({ params: idParams, body: z.object({ reason: z.string().trim().min(5).max(400), confirm: z.literal(true) }) }),
  async (req, res) => sendSuccess(res, await service.rollbackImport(actorFrom(req), sid(req), req.validated.body)));
router.get('/:id/errors', validate({ params: idParams }), async (req, res) => {
  const s = await service.getSession(sid(req));
  const { headers, rows } = await service.errorReportRows(sid(req));
  sendCsv(res, `Import_errors_${dl(s.fileName)}.csv`, toCsv(headers, rows));
});
router.get('/:id/summary.csv', validate({ params: idParams }), async (req, res) => {
  const s = await service.getSession(sid(req));
  const { headers, rows } = await service.summaryReportRows(sid(req));
  sendCsv(res, `Import_summary_${dl(s.fileName)}.csv`, toCsv(headers, rows));
});

export default router;
