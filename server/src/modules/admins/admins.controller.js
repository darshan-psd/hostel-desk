import { sendSuccess } from '../../utils/response.js';
import * as adminsService from './admins.service.js';

export async function list(_req, res) {
  sendSuccess(res, await adminsService.listAdmins());
}
