import { actorFrom } from '../../utils/request.js';
import { sendSuccess } from '../../utils/response.js';
import * as actions from './complaintActions.service.js';
import * as adminService from './complaints.admin.service.js';

// Shared by /api/admin/complaints and /api/manage/complaints. req.scope is set
// by the attachScope middleware; role permissions are enforced by the workflow.

export async function list(req, res) {
  const { items, meta } = await adminService.listAdminComplaints(req.validated.query, req.scope);
  sendSuccess(res, items, { meta });
}

export async function lookups(req, res) {
  sendSuccess(res, await adminService.getComplaintLookups(req.scope));
}

export async function show(req, res) {
  sendSuccess(res, await adminService.getAdminComplaint(actorFrom(req), req.validated.params.id));
}

/** Build a controller for an action service: (actor, id, body) → updated detail. */
const action = (run, message) => async (req, res) => {
  const complaint = await run(actorFrom(req), req.validated.params.id, req.body ?? {});
  sendSuccess(res, complaint, { message: typeof message === 'function' ? message(complaint) : message });
};

export const review = action(actions.review, 'Complaint marked as under review.');
export const forward = action(actions.forward, (c) =>
  c.supervisor ? `Forwarded to ${c.supervisor.fullName}${c.department ? ` (${c.department.name})` : ''}.` : 'Complaint forwarded.',
);
export const assign = action(actions.assign, (c) => `Assigned to ${c.assignment?.staff.fullName}.`);
export const priority = action(actions.changePriority, 'Priority updated.');
export const remark = action(actions.addManagerRemark, 'Remark added.');
export const approve = action(actions.approve, 'Work verified. The complaint is resolved.');
export const rework = action(actions.requestRework, 'Sent back to the staff member for more work.');
export const close = action(actions.closeComplaint, 'Complaint closed.');
export const escalate = action(actions.escalate, (c) => `Complaint escalated (level ${c.escalationLevel ?? 1}).`);
export const reject = action(actions.reject, 'Complaint rejected.');
export const cancel = action(actions.cancel, 'Complaint cancelled.');
export const reopen = action(actions.reopenByAdmin, 'Complaint reopened successfully. The original complaint token has been retained.');
