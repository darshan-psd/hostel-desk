import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import { authorize } from '../../middleware/authorize.js';
import { attachScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { idParamSchema } from '../../utils/validators.js';
import * as controller from './management.controller.js';
import * as v from './management.validation.js';

const byId = validate({ params: idParamSchema });
const body = (schema) => validate({ body: schema });
const query = (schema) => validate({ query: schema });

/**
 * Admin-only administration, mounted at /api/admin (the parent router already
 * enforces the admin role):
 *   /users                    Admin / Warden / Estate Manager / Supervisor accounts
 *   /departments              departments + default supervisors
 *   /state-classifications    Food state classifications (TN, AP, KL…)
 *   /students…                directory + lifecycle (deactivate, reactivate, bulk)
 *   /deactivation-requests    warden recommendations awaiting a decision
 *   /complaint-limits         monitoring, review, restriction
 *   /email-deliveries         email outbox status + retry
 */
export const adminManagementRouter = Router();
const a = adminManagementRouter;
a.use(attachScope);

a.get('/users', query(v.listUsersSchema), controller.listUsers);
a.post('/users', body(v.createUserSchema), controller.createUser);
a.get('/users/:id', byId, controller.showUser);
a.patch('/users/:id', byId, body(v.updateUserSchema), controller.updateUser);
a.post('/users/:id/status', byId, body(v.userStatusSchema), controller.setUserStatus);
a.post('/users/:id/reset-password', byId, body(v.resetPasswordSchema), controller.resetUserPassword);
a.get('/supervisors', query(v.supervisorsQuerySchema), controller.listSupervisors);

a.get('/departments', controller.listDepartments);
a.post('/departments', body(v.createDepartmentSchema), controller.createDepartment);
a.patch('/departments/:id', byId, body(v.updateDepartmentSchema), controller.updateDepartment);
a.delete('/departments/:id', byId, controller.deleteDepartment);

a.get('/state-classifications', controller.listStates);
a.post('/state-classifications', body(v.createStateSchema), controller.createState);
a.patch('/state-classifications/:id', byId, body(v.updateStateSchema), controller.updateState);

a.get('/students', query(v.listStudentsSchema), controller.listStudents);
a.post('/students/bulk-deactivation/preview', body(v.bulkPreviewSchema), controller.previewBulk);
a.post('/students/bulk-deactivation', body(v.bulkDeactivateSchema), controller.bulkDeactivate);
a.get('/students/:id', byId, controller.showStudent);
a.post('/students/:id/deactivate', byId, body(v.deactivateSchema), controller.deactivateStudent);
a.post('/students/:id/reactivate', byId, body(v.reactivateSchema), controller.reactivateStudent);
a.post('/students/:id/status', byId, body(v.accountStatusSchema), controller.setStudentStatus);
a.patch('/students/:id/academic', byId, body(v.academicSchema), controller.updateAcademic);

a.get('/deactivation-requests', query(v.requestsQuerySchema), controller.listRequests);
a.post('/deactivation-requests/:id/decision', byId, body(v.decideRequestSchema), controller.decideRequest);

a.get('/complaint-limits', query(v.limitsQuerySchema), controller.limitMonitoring);
a.post('/complaint-limits/students/:id/review', byId, body(v.limitReviewSchema), controller.reviewLimit);
a.post('/complaint-limits/students/:id/restrict', byId, body(v.restrictionSchema), controller.restrict);
a.post('/complaint-limits/students/:id/unrestrict', byId, body(v.restrictionSchema), controller.unrestrict);

a.get('/email-deliveries', query(v.emailDeliveriesSchema), controller.listEmails);
a.post('/email-deliveries/retry-failed', controller.retryFailedEmails);
a.post('/email-deliveries/:id/retry', byId, controller.retryEmail);
a.get('/login-attempts', query(v.loginAttemptsSchema), controller.loginAttempts);

/**
 * Shared management endpoints mounted at /api/manage (admin, warden, estate
 * manager, supervisor). Each route narrows the roles further where needed and
 * every query is limited to the caller's scope.
 */
export const manageSharedRouter = Router();
const m = manageSharedRouter;
const wardenDesk = authorize(ROLES.ADMIN, ROLES.WARDEN);
m.use(attachScope);

m.get('/supervisors', query(v.supervisorsQuerySchema), controller.listSupervisors);
m.get('/students', wardenDesk, query(v.listStudentsSchema), controller.listStudents);
m.get('/students/:id', wardenDesk, byId, controller.showStudent);
m.post('/students/:id/recommend-deactivation', authorize(ROLES.WARDEN), byId, body(v.recommendSchema), controller.recommendDeactivation);
m.get('/complaint-limits', wardenDesk, query(v.limitsQuerySchema), controller.limitMonitoring);
m.post('/complaint-limits/students/:id/review', wardenDesk, byId, body(v.limitReviewSchema), controller.reviewLimit);
