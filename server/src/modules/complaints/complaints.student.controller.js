import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import * as actions from './complaintActions.service.js';
import * as complaintsService from './complaints.service.js';

export async function dashboard(req, res) {
  sendSuccess(res, await complaintsService.getStudentDashboard(req.user.id));
}

export async function formOptions(req, res) {
  sendSuccess(res, await complaintsService.getComplaintFormOptions(req.user.id));
}

export async function create(req, res) {
  const complaint = await complaintsService.createStudentComplaint(req.user, req.body, req.files ?? []);
  sendCreated(res, complaint, { message: `Complaint submitted successfully. Your complaint token is ${complaint.ticketId}.` });
}

export async function list(req, res) {
  const { items, meta } = await complaintsService.listStudentComplaints(req.user.id, req.validated.query);
  sendSuccess(res, items, { meta });
}

export async function track(req, res) {
  sendSuccess(res, await complaintsService.findStudentTicket(req.user.id, req.validated.query.ticket));
}

export async function show(req, res) {
  sendSuccess(res, await complaintsService.getStudentComplaint(req.user.id, req.validated.params.id));
}

export async function reopen(req, res) {
  const complaint = await actions.reopenByStudent(actorFrom(req), req.validated.params.id, req.body, req.files ?? []);
  sendSuccess(res, complaint, {
    message: `Complaint reopened successfully. Your original complaint token ${complaint.ticketId} has been retained (reopen #${complaint.reopenCount}).`,
  });
}

export async function confirm(req, res) {
  const complaint = await actions.confirmResolution(actorFrom(req), req.validated.params.id, req.body);
  sendSuccess(res, complaint, { message: `Thanks for confirming. Complaint ${complaint.ticketId} is marked as verified.` });
}

export async function feedback(req, res) {
  const complaint = await actions.submitFeedback(actorFrom(req), req.validated.params.id, req.body);
  sendSuccess(res, complaint, { message: 'Thank you for your feedback.' });
}

export async function feedbackOverview(req, res) {
  sendSuccess(res, await complaintsService.getStudentFeedbackOverview(req.user.id));
}
