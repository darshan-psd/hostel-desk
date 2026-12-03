import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import * as studentsAdminService from '../students/students.admin.service.js';
import * as service from './rooms.admin.service.js';

const id = (req) => req.validated.params.id;

// Rooms
export async function list(req, res) {
  const { items, meta } = await service.listRooms(req.validated.query);
  sendSuccess(res, items, { meta });
}
export async function show(req, res) {
  sendSuccess(res, await service.getRoom(id(req)));
}
export async function create(req, res) {
  const room = await service.createRoom(actorFrom(req), req.body);
  sendCreated(res, room, { message: `Room ${room.roomNumber} created with its QR code.` });
}
export async function bulkCreate(req, res) {
  const result = await service.createRoomsInBulk(actorFrom(req), req.body);
  const skipped = result.skipped.length ? ` ${result.skipped.length} already existed and were skipped.` : '';
  sendCreated(res, result, { message: `${result.created.length} room(s) created.${skipped}` });
}
export async function update(req, res) {
  sendSuccess(res, await service.updateRoom(actorFrom(req), id(req), req.body), { message: 'Room updated.' });
}
export async function assignStudent(req, res) {
  sendSuccess(res, await service.assignStudent(actorFrom(req), id(req), req.body), { message: 'Student assigned to the room.' });
}

// Students
export async function listStudents(req, res) {
  const { items, meta } = await studentsAdminService.listStudents(req.validated.query);
  sendSuccess(res, items, { meta });
}
export async function showStudent(req, res) {
  sendSuccess(res, await studentsAdminService.getStudent(id(req)));
}
export async function transferStudent(req, res) {
  await service.transferStudent(actorFrom(req), id(req), req.body);
  sendSuccess(res, await studentsAdminService.getStudent(id(req)), { message: 'Student transferred.' });
}
export async function vacateStudent(req, res) {
  await service.vacateStudent(actorFrom(req), id(req), req.body);
  sendSuccess(res, await studentsAdminService.getStudent(id(req)), { message: 'Room vacated.' });
}

// QR codes
export async function listQr(req, res) {
  const { items, meta } = await service.listQrCodes(req.validated.query);
  sendSuccess(res, items, { meta });
}
export async function regenerateQr(req, res) {
  sendSuccess(res, await service.regenerateQr(actorFrom(req), id(req)), {
    message: 'New QR code generated. The old code no longer works.',
  });
}
export async function setQrStatus(req, res) {
  const room = await service.setQrStatus(actorFrom(req), id(req), req.body);
  sendSuccess(res, room, { message: room.qr.status === 'active' ? 'QR code activated.' : 'QR code deactivated.' });
}
export async function generateMissingQr(req, res) {
  const result = await service.generateMissingQrCodes(actorFrom(req));
  sendSuccess(res, result, { message: result.generated ? `${result.generated} QR code(s) generated.` : 'Every room already has a QR code.' });
}
