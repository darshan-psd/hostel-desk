import { z } from 'zod';
import { optionalId, optionalText, paginationSchema, patchText } from '../../utils/validators.js';

const roomNumber = z
  .string({ error: 'Enter a room number' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,20}$/, 'Use up to 20 letters, numbers or dashes');

const capacity = z.coerce.number({ error: 'Enter the capacity' }).int().min(1, 'At least 1 bed').max(50, 'At most 50 beds');

export const listRoomsSchema = z.object({
  ...paginationSchema,
  hostelId: optionalId,
  blockId: optionalId,
  floorId: optionalId,
  search: z.string().trim().max(60).optional(),
  occupancy: z.enum(['empty', 'available', 'full']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  qrStatus: z.enum(['active', 'inactive', 'missing']).optional(),
});

export const createRoomSchema = z.object({
  floorId: z.coerce.number({ error: 'Choose a floor' }).int().positive('Choose a floor'),
  roomNumber,
  capacity,
  notes: optionalText(300),
});

export const bulkRoomsSchema = z.object({
  floorId: z.coerce.number({ error: 'Choose a floor' }).int().positive('Choose a floor'),
  prefix: z.string().trim().max(10).default(''),
  from: z.coerce.number({ error: 'Enter the first number' }).int().min(0).max(99999),
  to: z.coerce.number({ error: 'Enter the last number' }).int().min(0).max(99999),
  capacity,
});

export const updateRoomSchema = z.object({
  roomNumber: roomNumber.optional(),
  capacity: capacity.optional(),
  notes: patchText(300),
  isActive: z.boolean().optional(),
  floorId: optionalId,
});

export const assignStudentSchema = z.object({
  studentId: z.coerce.number({ error: 'Choose a student' }).int().positive('Choose a student'),
  notes: optionalText(300),
});

export const transferSchema = z.object({
  roomId: z.coerce.number({ error: 'Choose a room' }).int().positive('Choose a room'),
  notes: optionalText(300),
});

export const vacateSchema = z.object({ notes: optionalText(300) });

export const qrStatusSchema = z.object({ status: z.enum(['active', 'inactive'], { error: 'Choose active or inactive' }) });
