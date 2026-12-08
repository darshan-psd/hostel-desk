import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../../constants/roles.js';
import { authorize } from '../../middleware/authorize.js';
import { attachScope } from '../../middleware/scope.js';
import { studentImportLimiter } from '../../middleware/rateLimiters.js';
import { validate } from '../../middleware/validate.js';
import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { sendExport } from '../../utils/tableExport.js';
import { dateString, idParamSchema, optionalId } from '../../utils/validators.js';
import { listStudentsSchema } from '../management/management.validation.js';
import * as directory from './students.directory.service.js';
import { exportStudentReport, STUDENT_REPORTS } from './students.reports.service.js';

/**
 * Student management additions under /api/admin (admin only). Registered
 * before the management router so these static paths win over /students/:id.
 */
const router = Router();
router.use(attachScope);

const id = (req) => req.validated.params.id;
const text = (max) => z.string().trim().max(max).nullable().optional();
const studentBody = {
  fullName: text(120),
  registerNumber: text(30),
  email: text(254),
  mobile: text(20),
  alternateMobile: text(20),
  department: text(80),
  course: text(80),
  academicYear: z.union([z.coerce.number().int(), z.string().trim().max(20)]).nullable().optional(),
  batch: text(40),
  section: text(20),
  admissionDate: text(20),
  expectedGraduationDate: text(20),
  bedNumber: text(10),
  roomId: z.coerce.number().int().positive().nullable().optional(),
};
const createSchema = z.object({ ...studentBody, accountStatus: z.enum(['active', 'inactive']).optional() }).strict();
const rosterUpdateSchema = z.object(studentBody).strict();
const accountUpdateSchema = z.object({ ...studentBody, confirmEmailChange: z.boolean().optional() }).omit({ roomId: true }).strict();
const statusSchema = z.object({ active: z.boolean(), reason: z.string().trim().min(3).max(500).optional() })
  .refine((v) => v.active || v.reason, { message: 'Give a reason for deactivating', path: ['reason'] });
const exportSchema = listStudentsSchema.extend({
  format: z.enum(['csv', 'xlsx', 'pdf']).default('csv'),
  report: z.enum(Object.keys(STUDENT_REPORTS)).default('students'),
  from: dateString.optional(),
  to: dateString.optional(),
});
const departmentSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9&-]{1,20}$/, 'Use letters, digits, & or -').nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  isActive: z.boolean().optional(),
});

router.get('/students/summary', async (req, res) => sendSuccess(res, await directory.directorySummary(req.scope)));
router.get('/students/form-options', async (req, res) => sendSuccess(res, await directory.formOptions()));
router.get('/students/room-options', validate({ query: z.object({ blockId: z.coerce.number().int().positive(), floorId: optionalId }) }),
  async (req, res) => sendSuccess(res, await directory.roomOptions(req.validated.query)));
router.get('/students/export', studentImportLimiter, validate({ query: exportSchema }), async (req, res) => {
  sendExport(res, await exportStudentReport(actorFrom(req), req.validated.query, req.scope));
});
router.post('/students', validate({ body: createSchema }), async (req, res) => {
  sendCreated(res, await directory.createStudent(actorFrom(req), req.validated.body), { message: 'Student added. They can now register by scanning the hostel QR code.' });
});
router.get('/students/roster/:id', validate({ params: idParamSchema }), async (req, res) => sendSuccess(res, await directory.getRosterStudent(id(req), req.scope)));
router.patch('/students/roster/:id', validate({ params: idParamSchema, body: rosterUpdateSchema }), async (req, res) => {
  sendSuccess(res, await directory.updateRosterStudent(actorFrom(req), id(req), req.validated.body), { message: 'Student updated.' });
});
router.post('/students/roster/:id/status', validate({ params: idParamSchema, body: statusSchema }), async (req, res) => {
  sendSuccess(res, await directory.setRosterStatus(actorFrom(req), id(req), req.validated.body));
});
router.patch('/students/:id', validate({ params: idParamSchema, body: accountUpdateSchema }), async (req, res) => {
  await directory.updateAccountStudent(actorFrom(req), id(req), req.validated.body);
  sendSuccess(res, null, { message: 'Student updated.' });
});

router.get('/academic-departments', async (req, res) => sendSuccess(res, (await directory.formOptions()).departments));
router.post('/academic-departments', validate({ body: departmentSchema.required({ name: true }) }), async (req, res) => {
  sendCreated(res, await directory.saveAcademicDepartment(actorFrom(req), null, req.validated.body));
});
router.patch('/academic-departments/:id', validate({ params: idParamSchema, body: departmentSchema }), async (req, res) => {
  sendSuccess(res, await directory.saveAcademicDepartment(actorFrom(req), id(req), req.validated.body));
});

/** Wardens get the same summary cards for their hostels via /api/manage. */
export const manageStudentsRouter = Router();
manageStudentsRouter.get('/students/summary', authorize(ROLES.ADMIN, ROLES.WARDEN), attachScope, async (req, res) => sendSuccess(res, await directory.directorySummary(req.scope)));

export default router;
