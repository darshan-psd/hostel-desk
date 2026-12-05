import { z } from 'zod';

/** Shared password policy. bcrypt only uses the first 72 bytes, so cap there. */
export const passwordSchema = z
  .string({ error: 'Enter a password' })
  .min(8, 'Password must be at least 8 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 characters')
  .refine((value) => /[A-Za-z]/.test(value), 'Password must include at least one letter')
  .refine((value) => /\d/.test(value), 'Password must include at least one number');

export const emailSchema = z
  .string({ error: 'Enter an email address' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254));

export const mobileSchema = z
  .string({ error: 'Enter a mobile number' })
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{10,15}$/, 'Enter a valid mobile number (10–15 digits)'));

export const idParamSchema = z.object({
  id: z.coerce.number({ error: 'Invalid id' }).int().positive('Invalid id'),
});

export const optionalId = z.coerce.number().int().positive().optional();

/** "a,b,c" → ['a','b','c'], restricted to `allowed`. */
export const csvEnum = (allowed) =>
  z
    .string()
    .optional()
    .transform((value) => (value ? value.split(',').map((part) => part.trim()).filter(Boolean) : undefined))
    .pipe(z.array(z.enum(allowed)).optional());

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();

export const booleanString = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));

export const paginationSchema = {
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
};

export const requiredText = (label, min, max) =>
  z
    .string({ error: `Enter ${label}` })
    .trim()
    .min(min, min > 1 ? `${label[0].toUpperCase()}${label.slice(1)} must be at least ${min} characters` : `Enter ${label}`)
    .max(max, `Keep ${label} under ${max} characters`);

/** For PATCH bodies: omitted → undefined (leave unchanged); '' or null → null (clear). */
export const patchText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .nullable()
    .transform((value) => (value ? value : null))
    .optional();

export const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .nullable()
    .transform((value) => (value ? value : null));
