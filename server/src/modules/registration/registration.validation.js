import { z } from 'zod';
import { emailSchema, mobileSchema, passwordSchema } from '../../utils/validators.js';

export const qrTokenSchema = z
  .string({ error: 'QR code is missing' })
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, 'This QR code is not valid');

export const qrParamsSchema = z.object({ token: qrTokenSchema });

const locationCode = (message) => z.string({ error: message }).trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, message);

/**
 * Where the student is registering from: a room's own QR code (`qrToken`), or
 * the hostel's QR code (`hostelQrToken`) plus the block and room they chose.
 */
export const placementFields = {
  qrToken: qrTokenSchema.optional(),
  hostelQrToken: qrTokenSchema.optional(),
  blockCode: locationCode('Choose your block').optional(),
  roomNumber: locationCode('Choose your room').optional(),
};

export function requirePlacement(value, ctx) {
  if (value.hostelQrToken) {
    if (!value.blockCode) ctx.addIssue({ code: 'custom', path: ['blockCode'], message: 'Choose your block' });
    if (!value.roomNumber) ctx.addIssue({ code: 'custom', path: ['roomNumber'], message: 'Choose your room' });
  } else if (!value.qrToken) {
    ctx.addIssue({ code: 'custom', path: ['qrToken'], message: 'QR code is missing' });
  }
}

export const startRegistrationSchema = z.object({
  ...placementFields,
  fullName: z
    .string({ error: 'Enter your full name' })
    .trim()
    .min(2, 'Enter your full name as in college records')
    .max(120, 'Name is too long'),
  registerNumber: z
    .string({ error: 'Enter your register number' })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9/-]{3,30}$/, 'Enter a valid register number'),
  department: z.string({ error: 'Choose your department' }).trim().min(2, 'Choose your department').max(80),
  academicYear: z.coerce
    .number({ error: 'Choose your academic year' })
    .int('Choose your academic year')
    .min(1, 'Choose your academic year')
    .max(6, 'Choose your academic year'),
  email: emailSchema,
  mobile: mobileSchema,
}).superRefine(requirePlacement);

export const resendSchema = z.object({
  verificationId: z.uuid('This verification has expired. Please start again.'),
});

export const completeRegistrationSchema = z.object({
  verificationId: z.uuid('This verification has expired. Please start again.'),
  code: z
    .string({ error: 'Enter the 6-digit code' })
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code from the email'),
  password: passwordSchema,
});
