import { ApiError } from '../../utils/ApiError.js';
import * as qrCodesRepository from './qrCodes.repository.js';

export const qrInvalid = () =>
  ApiError.notFound(
    'This QR code is not valid or has been replaced. Please ask the hostel office for help.',
    'QR_INVALID',
  );

/**
 * Work out which room a student is registering into (or linking): either the
 * room behind a room QR code, or the room they picked after scanning the
 * hostel's QR code. The room must be in service; capacity is checked by callers.
 *
 * @returns {Promise<{ room: object, note: string, roomQrId: number | null }>}
 */
export async function resolvePlacement({ qrToken, hostelQrToken, blockCode, roomNumber }) {
  if (hostelQrToken) {
    const hostelQr = await qrCodesRepository.findHostelQrByToken(hostelQrToken);
    if (!qrCodesRepository.isHostelQrUsable(hostelQr)) throw qrInvalid();
    const room = await qrCodesRepository.findRoomInHostel(hostelQr.hostel_id, blockCode, roomNumber);
    if (!qrCodesRepository.isRoomUsable(room)) {
      throw ApiError.validation('Choose your room.', { roomNumber: 'This room is not available. Choose another room.' });
    }
    return { room, note: `Hostel QR code #${hostelQr.qr_id}`, roomQrId: null };
  }

  const qr = await qrCodesRepository.findByTokenWithRoom(qrToken);
  if (!qrCodesRepository.isUsable(qr)) throw qrInvalid();
  return { room: qr, note: `QR code #${qr.qr_id}`, roomQrId: qr.qr_id };
}
