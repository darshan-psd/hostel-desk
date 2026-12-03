import { actorFrom } from '../../utils/request.js';
import { sendSuccess } from '../../utils/response.js';
import * as actions from './complaintActions.service.js';
import * as staffService from './complaints.staff.service.js';

export async function dashboard(req, res) {
  sendSuccess(res, await staffService.getStaffDashboard(req.user.id));
}

export async function list(req, res) {
  const { items, meta } = await staffService.listStaffComplaints(req.user.id, req.validated.query);
  sendSuccess(res, items, { meta });
}

export async function show(req, res) {
  sendSuccess(res, await staffService.getStaffComplaint(actorFrom(req), req.validated.params.id));
}

export async function accept(req, res) {
  sendSuccess(res, await actions.accept(actorFrom(req), req.validated.params.id), { message: 'Complaint accepted.' });
}

export async function start(req, res) {
  sendSuccess(res, await actions.start(actorFrom(req), req.validated.params.id), { message: 'Work started.' });
}

export async function remark(req, res) {
  sendSuccess(res, await actions.addStaffRemark(actorFrom(req), req.validated.params.id, req.body), { message: 'Remark added.' });
}

export async function uploadPhotos(req, res) {
  const complaint = await actions.uploadCompletionPhotos(actorFrom(req), req.validated.params.id, req.files ?? []);
  sendSuccess(res, complaint, { message: 'Photos uploaded.' });
}

export async function complete(req, res) {
  const complaint = await actions.complete(actorFrom(req), req.validated.params.id, req.body, req.files ?? []);
  sendSuccess(res, complaint, { message: 'Marked as completed. The hostel office will review your work.' });
}
