import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { authorize } from '../../middleware/authorize.js';
import { outpassSubmitLimiter, reportLimiter } from '../../middleware/rateLimiters.js';
import { outpassFilesUpload } from '../../middleware/upload.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { sendExport } from '../../utils/tableExport.js';
import { idParamSchema } from '../../utils/validators.js';
import { loadViewer } from './outpass.access.js';
import * as adminService from './outpass.admin.service.js';
import * as approvals from './outpass.approvals.js';
import * as calendar from './outpass.calendar.js';
import { listAudit } from './outpass.audit.js';
import { FACULTY_LEVELS, LEVELS } from './outpass.constants.js';
import * as documents from './outpass.document.js';
import * as insights from './outpass.insights.js';
import { listOutpasses, getOutpass } from './outpass.query.js';
import * as reports from './outpass.reports.js';
import * as studentService from './outpass.student.service.js';
import * as v from './outpass.validation.js';
import * as wardenService from './outpass.warden.service.js';

const byId = validate({ params: idParamSchema });
const body = (schema) => validate({ body: schema });
const query = (schema) => validate({ query: schema });
const idOf = (req) => req.validated.params.id;

/** Every handler gets the viewer whose visibility applies. */
const handle = (fn) => async (req, res) => fn(req, res, await loadViewer(req.user));
const list = (force = {}) => handle(async (req, res, viewer) => {
  const { items, meta } = await listOutpasses(viewer, { ...req.validated.query, ...force });
  sendSuccess(res, items, { meta });
});
const show = handle(async (req, res, viewer) => sendSuccess(res, await getOutpass(viewer, idOf(req))));

/** Read endpoints every outpass portal has. */
function addPortalRoutes(router) {
  router.get('/dashboard', handle(async (_req, res, viewer) => sendSuccess(res, await insights.dashboard(viewer))));
  addListRoutes(router, '/outpasses');
}
function addListRoutes(router, base) {
  router.get(`${base}/students`, query(v.studentsSchema), handle(async (req, res, viewer) => {
    const { items, meta } = await insights.listStudents(viewer, req.validated.query);
    sendSuccess(res, items, { meta });
  }));
  router.get(`${base}/filters`, handle(async (_req, res, viewer) => sendSuccess(res, await insights.filterOptions(viewer))));
  router.get(`${base}/analytics`, query(v.filterSchema), handle(async (req, res, viewer) => sendSuccess(res, await insights.analytics(viewer, req.validated.query))));
  router.get(`${base}/reports`, (req, res) => sendSuccess(res, reports.reportTypesFor(req.user.role)));
  router.get(`${base}/reports/:type`, reportLimiter, validate({ params: v.reportParams, query: v.reportSchema }), handle(async (req, res, viewer) => {
    const { type } = req.validated.params;
    const { format, ...filters } = req.validated.query;
    if (format) return sendExport(res, await reports.exportReport(actorFrom(req), viewer, type, format, filters));
    return sendSuccess(res, await reports.buildReport(viewer, type, filters, { limit: 50 }));
  }));
}

// ─── /api/outpasses: the student's own, plus shared file access ─────────────
export const outpassRouter = Router();
const student = authorize(ROLES.STUDENT);
const sendAttachment = handle(async (req, res, viewer) => {
  const file = await documents.openAttachment(viewer, idOf(req), req.validated.params.attachmentId);
  res.set({ 'Content-Type': file.mime, 'Content-Length': String(file.size), 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` });
  file.stream.on('error', () => res.destroy());
  file.stream.pipe(res);
});
const save = async (req, draftId) => {
  const id = await studentService.saveApplication(actorFrom(req), req.body, req.files ?? [], draftId);
  return getOutpass(await loadViewer(req.user), id);
};
const savedMessage = (req) => (req.body.submit ? 'Application submitted. Your Mentor has been notified.' : 'Draft saved.');

outpassRouter.get('/options', student, async (req, res) => sendSuccess(res, await studentService.formOptions(req.user.id)));
outpassRouter.get('/workflow-preview', student, query(v.previewSchema), async (req, res) => sendSuccess(res, await studentService.previewWorkflow(req.validated.query)));
outpassRouter.get('/dashboard', student, handle(async (_req, res, viewer) => sendSuccess(res, await insights.dashboard(viewer))));
outpassRouter.get('/my', student, query(v.listSchema), list());
outpassRouter.post('/', student, outpassSubmitLimiter, outpassFilesUpload, body(v.applicationSchema), async (req, res) => sendCreated(res, await save(req), { message: savedMessage(req) }));
outpassRouter.patch('/:id', student, byId, outpassSubmitLimiter, outpassFilesUpload, body(v.applicationSchema), async (req, res) => sendSuccess(res, await save(req, idOf(req)), { message: savedMessage(req) }));
outpassRouter.delete('/:id', student, byId, async (req, res) => {
  await studentService.deleteDraft(actorFrom(req), idOf(req));
  sendSuccess(res, null, { message: 'Draft deleted.' });
});
outpassRouter.patch('/:id/cancel', student, byId, body(v.cancelSchema), async (req, res) => {
  await approvals.cancel(actorFrom(req), idOf(req), req.body);
  sendSuccess(res, await getOutpass(await loadViewer(req.user), idOf(req)), { message: 'Application cancelled.' });
});
outpassRouter.post('/:id/generate', student, byId, reportLimiter, async (req, res) => {
  const { created } = await documents.generateDocument(actorFrom(req), idOf(req));
  sendSuccess(res, await getOutpass(await loadViewer(req.user), idOf(req)), { message: created ? 'Your official outpass has been generated.' : 'Your outpass was already generated.' });
});
// Any outpass role; what they can open is decided by the visibility rule.
outpassRouter.get('/:id', byId, show);
outpassRouter.get('/:id/timeline', byId, handle(async (req, res, viewer) => sendSuccess(res, (await getOutpass(viewer, idOf(req))).timeline)));
outpassRouter.get('/:id/download', byId, handle(async (req, res, viewer) => {
  const { buffer, fileName } = await documents.downloadDocument(actorFrom(req), viewer, idOf(req));
  sendExport(res, { buffer, fileName, contentType: 'application/pdf' });
}));
outpassRouter.get('/:id/attachments/:attachmentId', validate({ params: v.attachmentParams }), sendAttachment);

// ─── Decisions: /api/mentor, /api/hod, /api/dean, /api/warden ───────────────
/** PATCH /outpasses/:id/approve and /reject for one approval level. */
function addDecisionRoutes(router) {
  const decision = (value, schema) => [byId, body(schema), async (req, res) => {
    const { status } = await approvals.decide(actorFrom(req), idOf(req), { decision: value, remarks: req.body.remarks });
    const next = LEVELS.find((l) => l.pending === status);
    const message = value === 'reject' ? 'Application rejected. The student has been notified.'
      : next ? `Approved and forwarded to the ${next.label}.`
        : 'Outpass approved. The student has been notified and can now generate the official outpass.';
    sendSuccess(res, await getOutpass(await loadViewer(req.user), idOf(req)), { message });
  }];
  router.patch('/outpasses/:id/approve', ...decision('approve', v.approveSchema));
  router.patch('/outpasses/:id/reject', ...decision('reject', v.rejectSchema));
}

function approverRouter(level) {
  const router = Router();
  addPortalRoutes(router);
  router.get('/outpasses', query(v.listSchema), list());
  for (const view of ['pending', 'approved', 'rejected', 'emergency']) router.get(`/outpasses/${view}`, query(v.listSchema), list({ view }));
  if (level.role === ROLES.DEAN) {
    router.get('/departments', handle(async (_req, res, viewer) => sendSuccess(res, await insights.listDepartments(viewer))));
    router.get('/analytics', query(v.filterSchema), handle(async (req, res, viewer) => sendSuccess(res, await insights.analytics(viewer, req.validated.query))));
  }
  router.get('/outpasses/:id', byId, show);
  addDecisionRoutes(router);
  return router;
}
export const [mentorRouter, hodRouter, adRouter, deanRouter] = FACULTY_LEVELS.map(approverRouter);

// ─── /api/warden: final approval, plus oversight of the hostel's outpasses ──
export const wardenRouter = Router();
addPortalRoutes(wardenRouter);
wardenRouter.get('/outpasses', query(v.listSchema), list());
for (const view of ['pending', 'approved', 'rejected', 'valid', 'emergency']) wardenRouter.get(`/outpasses/${view}`, query(v.listSchema), list({ view }));
wardenRouter.get('/outpasses/:id', byId, show);
addDecisionRoutes(wardenRouter);
wardenRouter.get('/notifications', query(v.listSchema), async (req, res) => {
  const { items, meta } = await wardenService.listNotices(req.user.id, req.validated.query);
  sendSuccess(res, items, { meta });
});
for (const action of ['read', 'acknowledge']) {
  wardenRouter.patch(`/notifications/:id/${action}`, byId, async (req, res) => {
    await wardenService.markNotice(actorFrom(req), idOf(req), { acknowledge: action === 'acknowledge' });
    sendSuccess(res, null, { message: action === 'read' ? 'Marked as read.' : 'Acknowledged.' });
  });
}

// ─── /api/admin/… ───────────────────────────────────────────────────────────
export const outpassAdminRouter = Router();
outpassAdminRouter.get('/outpasses/dashboard', query(v.filterSchema), handle(async (req, res, viewer) => {
  const [summary, blocked] = await Promise.all([insights.summary(viewer, req.validated.query), approvals.blockedApplications()]);
  const students = await insights.listStudents(viewer, { incomplete: true, pageSize: 1 });
  sendSuccess(res, { summary, blocked, incompleteStudents: students.meta.total });
}));
addListRoutes(outpassAdminRouter, '/outpasses');
outpassAdminRouter.get('/outpasses/audit-logs', query(v.auditSchema), async (req, res) => {
  const { items, meta } = await listAudit(req.validated.query);
  sendSuccess(res, items, { meta });
});
outpassAdminRouter.get('/outpasses/report-schedules', async (_req, res) => sendSuccess(res, await reports.listSchedules()));
outpassAdminRouter.post('/outpasses/report-schedules', body(v.scheduleSchema), async (req, res) => sendCreated(res, await reports.saveSchedule(actorFrom(req), null, req.body), { message: 'Schedule created.' }));
outpassAdminRouter.patch('/outpasses/report-schedules/:id', byId, body(v.schedulePatchSchema), async (req, res) => sendSuccess(res, await reports.saveSchedule(actorFrom(req), idOf(req), req.body), { message: 'Schedule saved.' }));
outpassAdminRouter.delete('/outpasses/report-schedules/:id', byId, async (req, res) => {
  await reports.deleteSchedule(actorFrom(req), idOf(req));
  sendSuccess(res, null, { message: 'Schedule deleted.' });
});
outpassAdminRouter.post('/outpasses/report-deliveries/:id/retry', byId, async (req, res) => {
  await reports.retryDelivery(actorFrom(req), idOf(req));
  sendSuccess(res, null, { message: 'The report will be sent again shortly.' });
});
outpassAdminRouter.get('/outpasses', query(v.listSchema), list());
outpassAdminRouter.get('/outpasses/:id', byId, show);
outpassAdminRouter.post('/outpasses/:id/reassign', byId, body(v.reassignSchema), handle(async (req, res, viewer) => {
  await approvals.reassign(actorFrom(req), idOf(req), req.body);
  sendSuccess(res, await getOutpass(viewer, idOf(req)), { message: 'Application reassigned.' });
}));
outpassAdminRouter.patch('/outpasses/:id/revoke', byId, body(v.revokeSchema), handle(async (req, res, viewer) => {
  await approvals.revoke(actorFrom(req), idOf(req), req.body);
  sendSuccess(res, await getOutpass(viewer, idOf(req)), { message: 'Outpass revoked. The student and the warden have been notified.' });
}));

outpassAdminRouter.get('/outpass-faculty', async (_req, res) => sendSuccess(res, await adminService.facultyOptions()));
outpassAdminRouter.get('/schools', async (_req, res) => sendSuccess(res, await adminService.listSchools()));
outpassAdminRouter.post('/schools', body(v.schoolSchema), async (req, res) => sendCreated(res, await adminService.saveSchool(actorFrom(req), null, req.body), { message: 'School added.' }));
outpassAdminRouter.patch('/schools/:id', byId, body(v.schoolPatchSchema), async (req, res) => sendSuccess(res, await adminService.saveSchool(actorFrom(req), idOf(req), req.body), { message: 'School saved.' }));
outpassAdminRouter.delete('/schools/:id', byId, async (req, res) => {
  await adminService.deleteSchool(actorFrom(req), idOf(req));
  sendSuccess(res, null, { message: 'School deleted.' });
});
for (const { role } of FACULTY_LEVELS) {
  const base = `/${role}-assignments`;
  const moved = ({ transferred }) => (transferred ? ` ${transferred} undecided application(s) were moved.` : '');
  outpassAdminRouter.get(base, query(v.assignmentListSchema), async (req, res) => {
    const { items, meta } = await adminService.listAssignments(role, req.validated.query);
    sendSuccess(res, items, { meta });
  });
  outpassAdminRouter.post(base, body(v.assignmentSchema), async (req, res) => {
    const result = await adminService.createAssignment(actorFrom(req), role, req.body);
    if (result.unchanged) throw ApiError.conflict('This person already has this assignment.', 'NO_CHANGE');
    sendCreated(res, result, { message: `Assignment saved.${moved(result)}` });
  });
  outpassAdminRouter.patch(`${base}/:id`, byId, body(v.assignmentPatchSchema), async (req, res) => {
    const result = await adminService.changeAssignment(actorFrom(req), role, idOf(req), req.body);
    sendSuccess(res, result, { message: `Assignment saved.${moved(result)}` });
  });
  outpassAdminRouter.delete(`${base}/:id`, byId, async (req, res) => {
    const result = await adminService.endAssignment(actorFrom(req), role, idOf(req));
    sendSuccess(res, result, { message: `Assignment ended.${moved(result)}` });
  });
}
outpassAdminRouter.get('/outpass-types', async (_req, res) => sendSuccess(res, await adminService.listTypes()));
outpassAdminRouter.post('/outpass-types', body(v.typeSchema), async (req, res) => sendCreated(res, await adminService.saveType(actorFrom(req), null, req.body), { message: 'Type added.' }));
outpassAdminRouter.patch('/outpass-types/:id', byId, body(v.typePatchSchema), async (req, res) => sendSuccess(res, await adminService.saveType(actorFrom(req), idOf(req), req.body), { message: 'Type saved.' }));
// University calendar: decides working-day vs holiday routing for new requests.
outpassAdminRouter.get('/calendar', query(v.calendarListSchema), async (req, res) => sendSuccess(res, await calendar.listRules(req.validated.query)));
outpassAdminRouter.get('/calendar/month', query(v.calendarMonthSchema), async (req, res) => sendSuccess(res, await calendar.monthView(req.validated.query.month)));
outpassAdminRouter.post('/calendar', body(v.calendarSchema), async (req, res) => sendCreated(res, await calendar.saveRule(actorFrom(req), null, req.body), { message: 'Calendar entry added.' }));
outpassAdminRouter.put('/calendar/:id', byId, body(v.calendarSchema), async (req, res) => sendSuccess(res, await calendar.saveRule(actorFrom(req), idOf(req), req.body), { message: 'Calendar entry saved.' }));
outpassAdminRouter.delete('/calendar/:id', byId, async (req, res) => {
  await calendar.removeRule(actorFrom(req), idOf(req));
  sendSuccess(res, null, { message: 'Calendar entry removed.' });
});
outpassAdminRouter.get('/outpass-policy', async (_req, res) => sendSuccess(res, await adminService.getPolicy()));
outpassAdminRouter.patch('/outpass-policy', body(v.policySchema), async (req, res) => sendSuccess(res, await adminService.savePolicy(actorFrom(req), req.body), { message: 'Policy saved.' }));
