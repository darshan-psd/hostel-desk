import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { pool, withTransaction } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { maskEmail } from '../../utils/mask.js';
import { hashPassword } from '../../utils/password.js';
import { startSession } from '../auth/auth.service.js';
import * as qrCodesRepository from '../qr-codes/qrCodes.repository.js';
import { qrInvalid, resolvePlacement } from '../qr-codes/qrPlacement.js';
import * as roomsRepository from '../rooms/rooms.repository.js';
import * as studentsRepository from '../students/students.repository.js';
import * as usersRepository from '../users/users.repository.js';
import * as verification from './identityVerification.js';
import * as registrationRepository from './registration.repository.js';

const RESEND_COOLDOWN_SECONDS = 60;
const MAX_RESENDS = 3;
const MAX_VERIFICATIONS_PER_HOUR = 5;

const roomFull = () =>
  ApiError.conflict('This room is already at full capacity. Please contact the hostel office.', 'ROOM_FULL');

const verificationExpired = () =>
  ApiError.badRequest('This verification has expired. Please start again.', 'VERIFICATION_EXPIRED');

const roomLabel = (qr) => `Room ${qr.room_number}, ${qr.block_name}, ${qr.hostel_name}`;

/** Email the code; if the mail server is unreachable, say so instead of failing silently. */
async function deliverOrFail(message) {
  try {
    await verification.deliverCode(message);
  } catch (err) {
    logger.error('Could not send verification email', err);
    throw new ApiError(503, "We couldn't send the verification email right now. Please try again in a few minutes.", 'EMAIL_FAILED');
  }
}

function verificationResponse(otp, destination, code) {
  const resendAt = new Date(new Date(otp.last_sent_at).getTime() + RESEND_COOLDOWN_SECONDS * 1000);
  return {
    verificationId: otp.id,
    destination: maskEmail(destination),
    expiresAt: otp.expires_at,
    resendAvailableAt: resendAt,
    // Development convenience — never enabled in production (see config/env.js).
    ...(env.DEV_SHOW_OTP ? { devCode: code } : {}),
  };
}

/** Step 0 — what the student sees after scanning a room's QR code. */
export async function resolveQrCode(token) {
  const { room, roomQrId } = await resolvePlacement({ qrToken: token });
  await qrCodesRepository.recordScan(roomQrId);
  const departments = await studentsRepository.listRegistryDepartments();
  return { room: qrCodesRepository.toRoomSummary(room), departments };
}

/** Step 0 — what the student sees after scanning the hostel's QR code: its floors and rooms to choose from. */
export async function resolveHostelQrCode(token) {
  const qr = await qrCodesRepository.findHostelQrByToken(token);
  if (!qrCodesRepository.isHostelQrUsable(qr)) throw qrInvalid();
  await qrCodesRepository.recordHostelScan(qr.qr_id);
  const [blocks, departments] = await Promise.all([
    qrCodesRepository.hostelRoomChoices(qr.hostel_id),
    studentsRepository.listRegistryDepartments(),
  ]);
  return { hostel: { name: qr.hostel_name, code: qr.hostel_code, type: qr.hostel_type }, blocks, departments };
}

/**
 * A student pre-registered with a room (manual entry or import) must take that
 * room, and their own reservation does not count against its capacity.
 */
async function assertAllocatedRoom(entry, roomId, db) {
  if (entry.allocated_room_id && entry.allocated_room_id !== roomId) {
    const label = await studentsRepository.allocatedRoomLabel(entry.allocated_room_id, db);
    throw ApiError.conflict(`The hostel office has allocated you ${label}. Choose that room, or contact the hostel office to change it.`, 'ROOM_NOT_ALLOCATED');
  }
  const room = await roomsRepository.lockRoomForAssignment(roomId, db ?? pool, { exceptRegistryId: entry.id });
  if (room && room.occupied >= room.capacity) throw roomFull();
}

/** Step 1 — check the details against the college roster and email a code. */
export async function startRegistration(input, meta) {
  const { room: qr, note } = await resolvePlacement(input);
  if (qr.occupied >= qr.capacity) throw roomFull();

  const entry = await studentsRepository.findRegistryEntry(input.registerNumber);
  verification.assertMatchesRegistry(entry, input);
  await assertAllocatedRoom(entry, qr.room_id);

  if (await studentsRepository.registerNumberTaken(entry.register_number)) {
    throw ApiError.conflict('An account already exists for this register number. Please sign in instead.', 'ALREADY_REGISTERED');
  }
  if (await usersRepository.emailInUse(input.email)) {
    throw ApiError.conflict('An account with this email already exists. Please sign in instead.', 'EMAIL_IN_USE');
  }

  const recent = await registrationRepository.countRecentOtps(entry.register_number, 60);
  if (recent >= MAX_VERIFICATIONS_PER_HOUR) {
    throw new ApiError(429, 'Too many verification attempts for this register number. Please try again in an hour.', 'TOO_MANY_VERIFICATIONS');
  }

  const id = crypto.randomUUID();
  const code = verification.newCode();
  const otp = await withTransaction(async (client) => {
    await registrationRepository.closeOpenOtps(entry.register_number, client);
    return registrationRepository.createOtp(
      {
        id,
        destination: entry.email,
        subjectRef: entry.register_number,
        codeHash: verification.hashCode(id, code),
        expiresAt: new Date(Date.now() + env.OTP_TTL_MINUTES * 60_000),
        ip: meta.ip,
        // Server-verified facts the final step relies on — never re-read from the client.
        context: {
          roomId: qr.room_id,
          assignmentNote: note,
          roomLabel: roomLabel(qr),
          registryId: entry.id,
          registerNumber: entry.register_number,
          fullName: entry.full_name,
          department: entry.department,
          academicYear: input.academicYear,
          email: entry.email,
          mobile: input.mobile,
        },
      },
      client,
    );
  });

  await deliverOrFail({ email: entry.email, fullName: entry.full_name, code, roomLabel: roomLabel(qr) });
  return verificationResponse(otp, entry.email, code);
}

/** Send a fresh code (rate limited). */
export async function resendCode({ verificationId }) {
  const otp = await registrationRepository.findOtp(verificationId);
  if (!otp || otp.consumed_at) throw verificationExpired();
  if (otp.resend_count >= MAX_RESENDS) {
    throw new ApiError(429, "You've requested too many codes. Please start again.", 'TOO_MANY_RESENDS');
  }
  const waitSeconds = Math.ceil(
    (new Date(otp.last_sent_at).getTime() + RESEND_COOLDOWN_SECONDS * 1000 - Date.now()) / 1000,
  );
  if (waitSeconds > 0) {
    throw new ApiError(429, `Please wait ${waitSeconds} seconds before requesting another code.`, 'RESEND_TOO_SOON');
  }

  const code = verification.newCode();
  const updated = await registrationRepository.replaceOtpCode(verificationId, {
    codeHash: verification.hashCode(verificationId, code),
    expiresAt: new Date(Date.now() + env.OTP_TTL_MINUTES * 60_000),
  });
  if (!updated) throw verificationExpired();

  await deliverOrFail({
    email: updated.destination,
    fullName: updated.context.fullName,
    code,
    roomLabel: updated.context.roomLabel ?? 'your hostel room',
  });
  return verificationResponse(updated, updated.destination, code);
}

/** Step 2 — check the code, create the account, link the room and sign in. */
export async function completeRegistration({ verificationId, code, password }, meta) {
  // Use up an attempt first so parallel guesses can't exceed the limit.
  const attempt = await registrationRepository.claimAttempt(verificationId);
  if (!attempt) {
    const otp = await registrationRepository.findOtp(verificationId);
    if (!otp || otp.consumed_at) throw verificationExpired();
    if (new Date(otp.expires_at) <= new Date()) {
      throw ApiError.badRequest('This code has expired. Request a new one.', 'CODE_EXPIRED');
    }
    throw new ApiError(429, 'Too many incorrect codes. Request a new code to try again.', 'TOO_MANY_ATTEMPTS');
  }

  if (!verification.codeMatches(verificationId, code, attempt.code_hash)) {
    const remaining = attempt.max_attempts - attempt.attempts;
    throw ApiError.validation('That code is not correct.', {
      code: remaining > 0
        ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
        : 'Incorrect code. Request a new code to try again.',
    });
  }

  const passwordHash = await hashPassword(password);

  return withTransaction(async (client) => {
    const otp = await registrationRepository.lockOtp(verificationId, client);
    if (!otp || otp.consumed_at) throw verificationExpired();
    const details = otp.context;

    const room = await roomsRepository.lockRoomForAssignment(details.roomId, client, { exceptRegistryId: details.registryId });
    if (!room || !room.is_active || room.deleted_at) throw qrInvalid();
    if (room.occupied >= room.capacity) throw roomFull();
    const allocation = await client.query('SELECT allocated_room_id FROM student_registry WHERE id = $1', [details.registryId]);
    if (allocation.rows[0]?.allocated_room_id && allocation.rows[0].allocated_room_id !== details.roomId) {
      throw ApiError.conflict('Your room allocation changed. Start registration again.', 'ROOM_NOT_ALLOCATED');
    }

    if (await studentsRepository.registerNumberTaken(details.registerNumber, client)) {
      throw ApiError.conflict('An account already exists for this register number. Please sign in instead.', 'ALREADY_REGISTERED');
    }
    if (await usersRepository.emailInUse(details.email, client)) {
      throw ApiError.conflict('An account with this email already exists. Please sign in instead.', 'EMAIL_IN_USE');
    }

    const user = await usersRepository.createUser(
      { role: ROLES.STUDENT, fullName: details.fullName, email: details.email, mobile: details.mobile, passwordHash },
      client,
    );
    await studentsRepository.createStudent(
      {
        userId: user.id,
        registerNumber: details.registerNumber,
        department: details.department,
        academicYear: details.academicYear,
        registryId: details.registryId,
        verificationMethod: verification.VERIFICATION_METHOD,
      },
      client,
    );
    await roomsRepository.createAssignment(
      {
        studentId: user.id,
        roomId: details.roomId,
        source: 'qr_registration',
        // Verifications started before hostel QR codes existed only carry qrCodeId.
        notes: details.assignmentNote ?? `QR code #${details.qrCodeId}`,
      },
      client,
    );
    await registrationRepository.markOtpConsumed(verificationId, client);
    await usersRepository.recordSuccessfulLogin(user.id, client);

    return startSession(user, meta, client);
  });
}
