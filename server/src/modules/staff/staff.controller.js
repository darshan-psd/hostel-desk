import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import * as staffService from './staff.service.js';

export async function list(req, res) {
  const { items, meta } = await staffService.listStaff(req.validated.query);
  sendSuccess(res, items, { meta });
}

export async function show(req, res) {
  sendSuccess(res, await staffService.getStaffProfile(req.validated.params.id));
}

export async function create(req, res) {
  const result = await staffService.createStaff(actorFrom(req), req.body);
  sendCreated(res, result, { message: `${result.staff.fullName}'s account has been created.` });
}

export async function update(req, res) {
  sendSuccess(res, await staffService.updateStaff(actorFrom(req), req.validated.params.id, req.body), {
    message: 'Staff details updated.',
  });
}

export async function setStatus(req, res) {
  const staff = await staffService.setStaffStatus(actorFrom(req), req.validated.params.id, req.body);
  sendSuccess(res, staff, { message: staff.isActive ? 'Account activated.' : 'Account deactivated and signed out.' });
}

export async function resetPassword(req, res) {
  sendSuccess(res, await staffService.resetStaffPassword(actorFrom(req), req.validated.params.id, req.body), {
    message: 'Password reset. Share the temporary password securely.',
  });
}
