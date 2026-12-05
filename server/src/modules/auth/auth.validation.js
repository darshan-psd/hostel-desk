import { z } from 'zod';
import { passwordSchema } from '../../utils/validators.js';

const identifier = z
  .string({ error: 'Enter your email, register number or staff ID' })
  .trim()
  .min(1, 'Enter your email, register number or staff ID')
  .max(254, 'That identifier is too long');

export const loginSchema = z.object({
  identifier,
  password: z.string({ error: 'Enter your password' }).min(1, 'Enter your password').max(200),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: 'Enter your current password' }).min(1, 'Enter your current password').max(200),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'Choose a password different from your current one',
  });

export const forgotPasswordSchema = z.object({ identifier });

export const resetPasswordSchema = z.object({
  token: z.string({ error: 'Reset token is missing' }).trim().min(20, 'Reset link is invalid').max(200, 'Reset link is invalid'),
  newPassword: passwordSchema,
});
