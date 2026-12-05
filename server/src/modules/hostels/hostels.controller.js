import { actorFrom } from '../../utils/request.js';
import { sendCreated, sendSuccess } from '../../utils/response.js';
import * as service from './hostels.service.js';

const id = (req) => req.validated.params.id;

export async function list(_req, res) {
  sendSuccess(res, await service.listHostels());
}
export async function show(req, res) {
  sendSuccess(res, await service.getHostel(id(req)));
}
export async function create(req, res) {
  const hostel = await service.createHostel(actorFrom(req), req.body);
  sendCreated(res, hostel, { message: `${hostel.name} created.` });
}
export async function update(req, res) {
  sendSuccess(res, await service.updateHostel(actorFrom(req), id(req), req.body), { message: 'Hostel updated.' });
}
export async function setStatus(req, res) {
  const hostel = await service.setHostelStatus(actorFrom(req), id(req), req.body);
  sendSuccess(res, hostel, { message: hostel.isActive ? 'Hostel activated.' : 'Hostel deactivated.' });
}

export async function showBlock(req, res) {
  sendSuccess(res, await service.getBlock(id(req)));
}
export async function createBlock(req, res) {
  await service.createBlock(actorFrom(req), id(req), req.body);
  sendCreated(res, await service.getHostel(id(req)), { message: `Block "${req.body.name}" added.` });
}
export async function updateBlock(req, res) {
  await service.updateBlock(actorFrom(req), id(req), req.body);
  sendSuccess(res, null, { message: 'Block updated.' });
}
export async function deleteBlock(req, res) {
  await service.deleteBlock(actorFrom(req), id(req));
  sendSuccess(res, null, { message: 'Block deleted.' });
}

export async function createFloor(req, res) {
  await service.createFloor(actorFrom(req), id(req), req.body);
  sendCreated(res, null, { message: 'Floor added.' });
}
export async function updateFloor(req, res) {
  await service.updateFloor(actorFrom(req), id(req), req.body);
  sendSuccess(res, null, { message: 'Floor updated.' });
}
export async function deleteFloor(req, res) {
  await service.deleteFloor(actorFrom(req), id(req));
  sendSuccess(res, null, { message: 'Floor deleted.' });
}

// Hostel QR codes
export async function listQr(_req, res) {
  sendSuccess(res, await service.listHostelQrCodes());
}
export async function regenerateQr(req, res) {
  sendSuccess(res, await service.regenerateHostelQr(actorFrom(req), id(req)), {
    message: 'New QR code generated. The old code no longer works.',
  });
}
export async function setQrStatus(req, res) {
  const hostel = await service.setHostelQrStatus(actorFrom(req), id(req), req.body);
  sendSuccess(res, hostel, { message: hostel.qr.status === 'active' ? 'QR code activated.' : 'QR code deactivated.' });
}
