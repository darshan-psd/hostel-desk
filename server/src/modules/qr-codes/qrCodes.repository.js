import { pool } from '../../config/db.js';

// A room with everything needed to identify (and check) it.
const ROOM_COLUMNS = `
            r.id AS room_id, r.room_number, r.capacity, r.is_active AS room_active, r.deleted_at AS room_deleted_at,
            f.floor_number, f.label AS floor_label, f.is_active AS floor_active, f.deleted_at AS floor_deleted_at,
            b.id AS block_id, b.name AS block_name, b.code AS block_code,
            b.is_active AS block_active, b.deleted_at AS block_deleted_at,
            h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, h.hostel_type,
            h.is_active AS hostel_active, h.deleted_at AS hostel_deleted_at,
            (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied`;
const ROOM_JOINS = `
       JOIN floors f  ON f.id = r.floor_id
       JOIN blocks b  ON b.id = r.block_id
       JOIN hostels h ON h.id = b.hostel_id`;

/** A room QR code with everything needed to identify (and check) its room. */
export async function findByTokenWithRoom(token, db = pool) {
  const { rows } = await db.query(
    `SELECT q.id AS qr_id, q.status AS qr_status, ${ROOM_COLUMNS}
       FROM room_qr_codes q
       JOIN rooms r ON r.id = q.room_id ${ROOM_JOINS}
      WHERE q.token = $1`,
    [token],
  );
  return rows[0] ?? null;
}

/** A room picked by number from a hostel's QR code page. */
export async function findRoomInHostel(hostelId, blockCode, roomNumber, db = pool) {
  const { rows } = await db.query(
    `SELECT ${ROOM_COLUMNS}
       FROM rooms r ${ROOM_JOINS}
      WHERE h.id = $1 AND b.code = $2 AND r.room_number = $3
        AND r.deleted_at IS NULL AND b.deleted_at IS NULL`,
    [hostelId, blockCode, roomNumber],
  );
  return rows[0] ?? null;
}

/** True when the room, its floor, block and hostel are all in service. */
export function isRoomUsable(row) {
  return Boolean(
    row &&
      row.room_active && !row.room_deleted_at &&
      row.floor_active && !row.floor_deleted_at &&
      row.block_active && !row.block_deleted_at &&
      row.hostel_active && !row.hostel_deleted_at,
  );
}

/** True when the code is live and its room, floor, block and hostel are all in service. */
export function isUsable(row) {
  return Boolean(row && row.qr_status === 'active' && isRoomUsable(row));
}

export async function recordScan(qrId, db = pool) {
  await db.query('UPDATE room_qr_codes SET scan_count = scan_count + 1, last_scanned_at = now() WHERE id = $1', [qrId]);
}

/** Public, non-sensitive description of a room. */
export function toRoomSummary(row) {
  return {
    hostel: { name: row.hostel_name, code: row.hostel_code, type: row.hostel_type },
    block: { name: row.block_name, code: row.block_code },
    floor: { number: row.floor_number, label: row.floor_label },
    roomNumber: row.room_number,
    capacity: row.capacity,
    occupied: row.occupied,
    isFull: row.occupied >= row.capacity,
  };
}

// ─── Hostel QR codes ────────────────────────────────────────────────────────

export async function findHostelQrByToken(token, db = pool) {
  const { rows } = await db.query(
    `SELECT q.id AS qr_id, q.status AS qr_status,
            h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, h.hostel_type,
            h.is_active AS hostel_active, h.deleted_at AS hostel_deleted_at
       FROM hostel_qr_codes q
       JOIN hostels h ON h.id = q.hostel_id
      WHERE q.token = $1`,
    [token],
  );
  return rows[0] ?? null;
}

export function isHostelQrUsable(row) {
  return Boolean(row && row.qr_status === 'active' && row.hostel_active && !row.hostel_deleted_at);
}

export async function recordHostelScan(qrId, db = pool) {
  await db.query('UPDATE hostel_qr_codes SET scan_count = scan_count + 1, last_scanned_at = now() WHERE id = $1', [qrId]);
}

/**
 * Rooms a student can choose after scanning the hostel's code, grouped
 * block → floor → room. Only in-service rooms; no internal ids or occupants.
 */
export async function hostelRoomChoices(hostelId, db = pool) {
  const { rows } = await db.query(
    `SELECT b.code AS block_code, b.name AS block_name, f.floor_number, f.label AS floor_label,
            r.room_number, r.capacity,
            (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL)
              + (SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = r.id AND sr.is_active AND NOT EXISTS (SELECT 1 FROM students sx WHERE sx.registry_id = sr.id OR sx.register_number = sr.register_number)) AS occupied
       FROM rooms r ${ROOM_JOINS}
      WHERE h.id = $1
        AND r.is_active AND r.deleted_at IS NULL
        AND f.is_active AND f.deleted_at IS NULL
        AND b.is_active AND b.deleted_at IS NULL
      ORDER BY b.code, f.floor_number, r.room_number`,
    [hostelId],
  );

  const blocks = [];
  for (const row of rows) {
    let block = blocks.at(-1);
    if (block?.code !== row.block_code) {
      block = { code: row.block_code, name: row.block_name, floors: [] };
      blocks.push(block);
    }
    let floor = block.floors.at(-1);
    if (floor?.number !== row.floor_number) {
      floor = { number: row.floor_number, label: row.floor_label, rooms: [] };
      block.floors.push(floor);
    }
    floor.rooms.push({ roomNumber: row.room_number, isFull: row.occupied >= row.capacity });
  }
  return blocks;
}
