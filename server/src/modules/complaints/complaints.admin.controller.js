import { actorFrom } from '../../utils/request.js';
import { sendSuccess } from '../../utils/response.js';
import * as actions from './complaintActions.service.js';
import * as adminService from './complaints.admin.service.js';

export async function list(req, res) {
  const { items, meta } = await adminService.listAdminComplaints(req.validated.query);
  sendSuccess(res, items, { meta });
}

export async function lookups(_req, res) {
  sendSuccess(res, await adminService.getComplaintLookups());
}

export async function show(req, res) {
  sendSuccess(res, await adminService.getAdminComplaint(actorFrom(req), req.validated.params.id));
}

/** Build a controller for an action service: (actor, id, body) → updated detail. */
const action = (run, message) => async (req, res) => {
  const complaint = await run(actorFrom(req), req.validated.params.id, req.body ?? {});
  sendSuccess(res, complaint, { message: typeof message === 'function' ? message(complaint) : message });
};

export const review = action(actions.review, 'Complaint marked as reviewed.');
export const assign = action(actions.assign, (c) => `Assigned to ${c.assignment?.staff.fullName}.`);
export const priority = action(actions.changePriority, 'Priority updated.');
export const remark = action(actions.addAdminRemark, 'Remark added.');
export const approve = action(actions.approve, 'Work approved. The complaint is resolved.');
export const rework = action(actions.requestRework, 'Sent back to the staff member for more work.');
export const reject = action(actions.reject, 'Complaint rejected.');
export const cancel = action(actions.cancel, 'Complaint cancelled.');
export const reopen = action(actions.reopenByAdmin, 'Complaint reopened.');
