import { z } from 'zod';
import {
  emailSchema,
  mobileSchema,
  optionalId,
  optionalText,
  paginationSchema,
  passwordSchema,
  requiredText,
} from '../../utils/validators.js';

export const AVAILABILITY = ['available', 'busy', 'on_leave', 'off_duty'];

const nullableId = z
  .union([z.coerce.number().int().positive(), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

/** Absent → keep the current department (or use the category's); empty / null → no department. */
const departmentRef = z
  .union([z.coerce.number().int().positive(), z.literal(''), z.null()])
  .optional()
  .transform((value) => (value === undefined ? undefined : value || null));

const staffFields = {
  fullName: requiredText('the full name', 2, 120),
  staffCode: z
    .string({ error: 'Enter a staff ID' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,30}$/, 'Use 2–30 letters, numbers or dashes (e.g. STF-E02)'),
  email: emailSchema,
  mobile: mobileSchema,
  categoryId: nullableId,
  departmentId: departmentRef,
  department: optionalText(80),
  specialization: z.string().trim().max(60, 'Keep this under 60 characters').nullish(),
  hostelId: nullableId,
  blockId: nullableId,
  availability: z.enum(AVAILABILITY).default('available'),
};

export const createStaffSchema = z.object({
  ...staffFields,
  isActive: z.boolean().optional().default(true),
  // Leave empty to generate a secure temporary password.
  password: z.union([passwordSchema, z.literal('')]).optional().transform((value) => value || null),
});

export const updateStaffSchema = z.object(staffFields);

export const staffStatusSchema = z.object({ isActive: z.boolean({ error: 'isActive must be true or false' }) });

export const resetPasswordSchema = z.object({
  password: z.union([passwordSchema, z.literal('')]).optional().transform((value) => value || null),
});

export const listStaffSchema = z.object({
  ...paginationSchema,
  search: z.string().trim().max(100).optional(),
  categoryId: optionalId,
  departmentId: optionalId,
  hostelId: optionalId,
  status: z.enum(['active', 'inactive']).optional(),
  availability: z.enum(AVAILABILITY).optional(),
});
