import { z } from 'zod';
import { optionalText, patchText, requiredText } from '../../utils/validators.js';

const code = z
  .string({ error: 'Enter a short code' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,20}$/, 'Use up to 20 letters, numbers or dashes');

const phone = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(\+?[0-9]{10,15})?$/, 'Enter a valid phone number'))
  .optional()
  .nullable()
  .transform((value) => (value ? value : null));

export const hostelSchema = z.object({
  name: requiredText('the hostel name', 2, 120),
  code,
  hostelType: z.enum(['boys', 'girls', 'co_ed'], { error: 'Choose the hostel type' }),
  address: optionalText(300),
  wardenName: optionalText(120),
  wardenPhone: phone,
  description: optionalText(500),
});

export const statusSchema = z.object({ isActive: z.boolean({ error: 'isActive must be true or false' }) });

export const blockSchema = z.object({
  name: requiredText('the block name', 1, 80),
  code,
  description: optionalText(300),
});

export const updateBlockSchema = z.object({
  name: requiredText('the block name', 1, 80).optional(),
  code: code.optional(),
  description: patchText(300),
  isActive: z.boolean().optional(),
});

export const floorSchema = z.object({
  floorNumber: z.coerce.number({ error: 'Enter the floor number' }).int().min(-5).max(200),
  label: optionalText(60),
});

export const updateFloorSchema = z.object({
  floorNumber: z.coerce.number().int().min(-5).max(200).optional(),
  label: patchText(60),
  isActive: z.boolean().optional(),
});
