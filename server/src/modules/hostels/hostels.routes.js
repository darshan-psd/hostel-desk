import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { idParamSchema } from '../../utils/validators.js';
import { qrStatusSchema } from '../rooms/rooms.admin.validation.js';
import * as controller from './hostels.controller.js';
import {
  blockSchema,
  floorSchema,
  hostelSchema,
  statusSchema,
  updateBlockSchema,
  updateFloorSchema,
} from './hostels.validation.js';

// Mounted at /api/admin (paths /hostels…, /blocks…, /floors…, /qr-codes/hostels).
const router = Router();
const byId = validate({ params: idParamSchema });
const body = (schema) => validate({ body: schema });

router.get('/hostels', controller.list);
router.post('/hostels', body(hostelSchema), controller.create);
router.get('/hostels/:id', byId, controller.show);
router.put('/hostels/:id', byId, body(hostelSchema), controller.update);
router.post('/hostels/:id/status', byId, body(statusSchema), controller.setStatus);
router.post('/hostels/:id/qr/regenerate', byId, controller.regenerateQr);
router.post('/hostels/:id/qr/status', byId, body(qrStatusSchema), controller.setQrStatus);
router.get('/qr-codes/hostels', controller.listQr);
router.post('/hostels/:id/blocks', byId, body(blockSchema), controller.createBlock);

router.get('/blocks/:id', byId, controller.showBlock);
router.patch('/blocks/:id', byId, body(updateBlockSchema), controller.updateBlock);
router.delete('/blocks/:id', byId, controller.deleteBlock);
router.post('/blocks/:id/floors', byId, body(floorSchema), controller.createFloor);

router.patch('/floors/:id', byId, body(updateFloorSchema), controller.updateFloor);
router.delete('/floors/:id', byId, controller.deleteFloor);

export default router;
