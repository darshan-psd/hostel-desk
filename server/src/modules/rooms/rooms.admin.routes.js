import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { idParamSchema, optionalId, paginationSchema } from '../../utils/validators.js';
import * as controller from './rooms.admin.controller.js';
import {
  assignStudentSchema,
  bulkRoomsSchema,
  createRoomSchema,
  listRoomsSchema,
  qrStatusSchema,
  transferSchema,
  updateRoomSchema,
  vacateSchema,
} from './rooms.admin.validation.js';

// Mounted at /api/admin (paths /rooms…, /students…, /qr-codes…).
const router = Router();
const byId = validate({ params: idParamSchema });
const body = (schema) => validate({ body: schema });

const listStudentsSchema = z.object({
  ...paginationSchema,
  search: z.string().trim().max(100).optional(),
  hostelId: optionalId,
  blockId: optionalId,
  roomStatus: z.enum(['assigned', 'unassigned']).optional(),
});

router.get('/rooms', validate({ query: listRoomsSchema }), controller.list);
router.post('/rooms', body(createRoomSchema), controller.create);
router.post('/rooms/bulk', body(bulkRoomsSchema), controller.bulkCreate);
router.get('/rooms/:id', byId, controller.show);
router.patch('/rooms/:id', byId, body(updateRoomSchema), controller.update);
router.post('/rooms/:id/students', byId, body(assignStudentSchema), controller.assignStudent);
router.post('/rooms/:id/qr/regenerate', byId, controller.regenerateQr);
router.post('/rooms/:id/qr/status', byId, body(qrStatusSchema), controller.setQrStatus);

router.get('/students', validate({ query: listStudentsSchema }), controller.listStudents);
router.get('/students/:id', byId, controller.showStudent);
router.post('/students/:id/transfer', byId, body(transferSchema), controller.transferStudent);
router.post('/students/:id/vacate', byId, body(vacateSchema), controller.vacateStudent);

router.get('/qr-codes', validate({ query: listRoomsSchema }), controller.listQr);
router.post('/qr-codes/generate-missing', controller.generateMissingQr);

export default router;
