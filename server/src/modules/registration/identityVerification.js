import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { maskEmail, normalizeName } from '../../utils/mask.js';
import { generateNumericCode } from '../../utils/tokens.js';
import { sendEmail } from '../../integrations/email/index.js';

/**
 * Identity verification strategy: "college roster + email OTP".
 *
 *   1. The register number must exist in the college roster (student_registry),
 *      and the name, department and year given must match that record.
 *   2. A one-time code is sent to the email on the roster record, proving the
 *      person registering controls the student's college mailbox.
 *
 * Everything that is specific to this strategy lives in this file, so it can be
 * swapped (college SSO, SMS OTP, an ERP API…) without touching the registration flow.
 */

export const VERIFICATION_METHOD = 'registry_otp';

/**
 * Compare submitted details with the roster entry. Throws an ApiError describing
 * the first problem; returns normally when the details match.
 */
export function assertMatchesRegistry(entry, details) {
  if (!entry || !entry.is_active) {
    throw ApiError.validation("We couldn't verify these details.", {
      registerNumber: "We couldn't find this register number in the college records",
    });
  }

  const nameMatches = normalizeName(entry.full_name) === normalizeName(details.fullName);
  const departmentMatches = entry.department === details.department;
  const yearMatches = entry.academic_year == null || entry.academic_year === details.academicYear;
  if (!nameMatches || !departmentMatches || !yearMatches) {
    throw ApiError.badRequest(
      "These details don't match the college records for this register number. Check your name, department and year, or contact the hostel office.",
      'DETAILS_MISMATCH',
    );
  }

  if (!entry.email) {
    throw ApiError.conflict(
      'Your college record has no email address, so we can’t verify you online. Please contact the hostel office.',
      'NO_VERIFIED_CONTACT',
    );
  }
  if (entry.email !== details.email) {
    throw ApiError.validation('Use your college email address.', {
      email: `Use the email address on your college record (${maskEmail(entry.email)})`,
    });
  }
}

/** Keyed hash so a leaked database row can't be brute-forced offline. */
export function hashCode(verificationId, code) {
  return crypto.createHmac('sha256', env.fileUrlSecret).update(`otp:${verificationId}:${code}`).digest('hex');
}

export function codeMatches(verificationId, code, storedHash) {
  const expected = Buffer.from(hashCode(verificationId, code));
  const stored = Buffer.from(storedHash);
  return expected.length === stored.length && crypto.timingSafeEqual(expected, stored);
}

export function newCode() {
  return generateNumericCode(6);
}

export async function deliverCode({ email, fullName, code, roomLabel }) {
  await sendEmail({
    to: email,
    subject: `${code} is your DSU Help Desk verification code`,
    text:
      `Hi ${fullName},\n\n` +
      `Use this code to finish creating your DSU Help Desk account (Dhanalakshmi Srinivasan University) for ${roomLabel}:\n\n` +
      `    ${code}\n\n` +
      `The code expires in ${env.OTP_TTL_MINUTES} minutes. If you didn't try to register, you can ignore this email.`,
  });
}
