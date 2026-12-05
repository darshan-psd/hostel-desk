import { withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import * as qrCodesRepository from '../qr-codes/qrCodes.repository.js';
import { resolvePlacement } from '../qr-codes/qrPlacement.js';
import * as roomsRepository from '../rooms/rooms.repository.js';
import * as usersRepository from '../users/users.repository.js';
import { getUserProfile } from '../users/users.service.js';

/** Students manage their contact number; identity details come from college records. */
export async function updateProfile(studentId, { mobile }) {
  await usersRepository.updateMobile(studentId, mobile);
  return getUserProfile(studentId);
}

/**
 * "Room identification" for a registered student who has no room yet:
 * scanning a room's QR code (or the hostel's code and picking the room) links
 * it. Students who already have a room must ask the hostel office for a transfer.
 */
export async function linkRoomByQr(studentId, placementInput) {
  const { room, note, roomQrId } = await resolvePlacement(placementInput);

  await withTransaction(async (client) => {
    const current = await roomsRepository.findCurrentAssignment(studentId, client);
    if (current) {
      throw ApiError.conflict(
        'Your account is already linked to a room. Room changes are handled by the hostel office.',
        'ALREADY_HAS_ROOM',
      );
    }
    const locked = await roomsRepository.lockRoomForAssignment(room.room_id, client);
    if (locked.occupied >= locked.capacity) {
      throw ApiError.conflict('This room is already at full capacity. Please contact the hostel office.', 'ROOM_FULL');
    }
    await roomsRepository.createAssignment(
      { studentId, roomId: room.room_id, source: 'qr_registration', notes: `Linked by student via ${note}` },
      client,
    );
  });
  if (roomQrId) await qrCodesRepository.recordScan(roomQrId);

  return getUserProfile(studentId);
}
