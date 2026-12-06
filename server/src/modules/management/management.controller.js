import { actorFrom } from '../../utils/request.js';
import { sendCsv, toCsv } from '../../utils/csv.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import { listLoginAttempts } from '../auth/loginAttempts.service.js';
import * as limits from '../complaint-limits/complaintLimits.service.js';
import * as departments from '../departments/departments.service.js';
import * as emailDeliveries from '../email-deliveries/emailDeliveries.service.js';
import * as studentsAdmin from '../students/students.admin.service.js';
import * as lifecycle from '../students/students.lifecycle.service.js';
import * as management from './management.service.js';

const id = (req) => req.validated.params.id;

// ─── Management users (admin only) ─────────────────────────────────────────
export async function listUsers(req, res) {
  const { items, meta } = await management.listUsers(req.validated.query);
  sendSuccess(res, items, { meta });
}
export async function showUser(req, res) {
  sendSuccess(res, await management.getUser(id(req)));
}
export async function createUser(req, res) {
  const { user, temporaryPassword } = await management.createUser(actorFrom(req), req.body);
  // The temporary password is shown once to the admin who created the account and never stored in plain text.
  sendCreated(res, { user, temporaryPassword }, { message: `${user.roleLabel} account created for ${user.fullName}.` });
}
export async function updateUser(req, res) {
  sendSuccess(res, await management.updateUser(actorFrom(req), id(req), req.body), { message: 'Account updated.' });
}
export async function setUserStatus(req, res) {
  const user = await management.setUserStatus(actorFrom(req), id(req), req.body);
  sendSuccess(res, user, { message: user.isActive ? 'Account activated.' : 'Account deactivated and signed out everywhere.' });
}
export async function resetUserPassword(req, res) {
  sendSuccess(res, await management.resetUserPassword(actorFrom(req), id(req), req.body), {
    message: 'Password reset. The user must choose a new password at next sign-in.',
  });
}
export async function listSupervisors(req, res) {
  sendSuccess(res, await management.listSupervisors(req.validated.query));
}

// ─── Departments & state classifications ───────────────────────────────────
export async function listDepartments(_req, res) {
  sendSuccess(res, await departments.listDepartments());
}
export async function createDepartment(req, res) {
  sendCreated(res, await departments.createDepartment(actorFrom(req), req.body), { message: 'Department created.' });
}
export async function updateDepartment(req, res) {
  sendSuccess(res, await departments.updateDepartment(actorFrom(req), id(req), req.body), { message: 'Department updated.' });
}
export async function deleteDepartment(req, res) {
  await departments.deleteDepartment(actorFrom(req), id(req));
  sendSuccess(res, null, { message: 'Department deleted.' });
}
export async function listStates(_req, res) {
  sendSuccess(res, await departments.listStateClassifications());
}
export async function createState(req, res) {
  sendCreated(res, await departments.createStateClassification(actorFrom(req), req.body), { message: 'Classification added.' });
}
export async function updateState(req, res) {
  sendSuccess(res, await departments.updateStateClassification(actorFrom(req), id(req), req.body), { message: 'Classification updated.' });
}

// ─── Students (scoped: admin sees all, wardens their hostels) ───────────────
export async function listStudents(req, res) {
  const { items, meta } = await studentsAdmin.listStudents(req.validated.query, req.scope);
  sendSuccess(res, items, { meta });
}
export async function showStudent(req, res) {
  sendSuccess(res, await studentsAdmin.getStudent(id(req), req.scope));
}
export async function deactivateStudent(req, res) {
  sendSuccess(res, await lifecycle.deactivateStudent(actorFrom(req), id(req), req.body), {
    message: 'Student account deactivated successfully. Previous complaint records have been preserved.',
  });
}
export async function reactivateStudent(req, res) {
  sendSuccess(res, await lifecycle.reactivateStudent(actorFrom(req), id(req), req.body), { message: 'Student account reactivated.' });
}
export async function setStudentStatus(req, res) {
  sendSuccess(res, await lifecycle.setAccountStatus(actorFrom(req), id(req), req.body), { message: 'Account status updated.' });
}
export async function updateAcademic(req, res) {
  sendSuccess(res, await lifecycle.updateAcademicRecord(actorFrom(req), id(req), req.body), { message: 'Academic record updated.' });
}
export async function previewBulk(req, res) {
  sendSuccess(res, await lifecycle.previewBulkDeactivation(req.body));
}
export async function bulkDeactivate(req, res) {
  const result = await lifecycle.bulkDeactivate(actorFrom(req), req.body);
  sendSuccess(res, result, {
    message: `${result.deactivated} student account(s) deactivated successfully${result.skipped ? ` (${result.skipped} already inactive)` : ''}. Previous complaint records have been preserved.`,
  });
}
export async function recommendDeactivation(req, res) {
  sendCreated(res, await lifecycle.recommendDeactivation(actorFrom(req), req.scope, id(req), req.body), {
    message: 'Recommendation sent to the admin for approval.',
  });
}
export async function listRequests(req, res) {
  const { items, meta } = await lifecycle.listDeactivationRequests(req.validated.query);
  sendSuccess(res, items, { meta });
}
export async function decideRequest(req, res) {
  const result = await lifecycle.decideDeactivationRequest(actorFrom(req), id(req), req.body);
  sendSuccess(res, result, { message: result.decision === 'approve' ? 'Student account deactivated successfully. Previous complaint records have been preserved.' : 'Request rejected.' });
}

// ─── Complaint-limit monitoring ────────────────────────────────────────────
export async function limitMonitoring(req, res) {
  const query = req.validated.query;
  if (query.format === 'csv') {
    const result = await limits.listMonitoring(req.scope, { ...query, all: true });
    const csv = toCsv(
      ['Student', 'Register number', 'Hostel', 'Block', 'Room', 'Counted', 'Limit', 'Limit source', 'Excess', 'Status', 'Open', 'Resolved',
        'Reopened', 'Reopen events', 'Duplicates', 'Latest complaint', 'Review', 'Restricted'],
      result.items.map((item) => [
        item.student.fullName,
        item.student.registerNumber,
        item.location?.hostel.name,
        item.location?.block.name,
        item.location?.roomNumber,
        item.count,
        item.limit,
        item.limitSource,
        item.excess,
        item.status,
        item.openComplaints,
        item.resolvedComplaints,
        item.reopenedComplaints,
        item.reopenEvents,
        item.duplicateComplaints,
        item.latestComplaintAt,
        item.review?.status,
        item.student.complaintRestricted ? 'yes' : 'no',
      ]),
    );
    sendCsv(res, `complaint-limits-${result.period.start}-to-${result.period.end}.csv`, csv);
    return;
  }
  sendSuccess(res, await limits.listMonitoring(req.scope, query));
}
export async function reviewLimit(req, res) {
  sendSuccess(res, await limits.reviewStudent(actorFrom(req), req.scope, id(req), req.body), { message: 'Review saved.' });
}
export async function restrict(req, res) {
  sendSuccess(res, await limits.restrictStudent(actorFrom(req), id(req), req.body), {
    message: 'New non-emergency complaints from this student are now restricted. Emergency reporting stays available.',
  });
}
export async function unrestrict(req, res) {
  sendSuccess(res, await limits.removeRestriction(actorFrom(req), id(req), req.body), { message: 'Restriction removed.' });
}

// ─── Email outbox ──────────────────────────────────────────────────────────
export async function listEmails(req, res) {
  const { items, summary, meta } = await emailDeliveries.listEmailDeliveries(req.validated.query);
  sendSuccess(res, { items, summary }, { meta });
}
export async function retryEmail(req, res) {
  sendSuccess(res, await emailDeliveries.retryEmailDelivery(actorFrom(req), id(req)), { message: 'Email queued for another attempt.' });
}
export async function retryFailedEmails(req, res) {
  const result = await emailDeliveries.retryFailedEmailDeliveries(actorFrom(req));
  sendSuccess(res, result, { message: `${result.requeued} failed email(s) queued again.` });
}

export async function loginAttempts(req, res) {
  const { items, meta } = await listLoginAttempts(req.validated.query);
  sendSuccess(res, items, { meta });
}
