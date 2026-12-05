import { sendSuccess } from '../../utils/response.js';
import * as studentsService from './students.service.js';

export async function updateProfile(req, res) {
  const user = await studentsService.updateProfile(req.user.id, req.body);
  sendSuccess(res, user, { message: 'Your profile has been updated.' });
}

export async function linkRoom(req, res) {
  const user = await studentsService.linkRoomByQr(req.user.id, req.body);
  sendSuccess(res, user, { message: 'This room is now linked to your account.' });
}
