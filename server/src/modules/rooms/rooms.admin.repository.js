import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';
import { likePattern } from '../../utils/request.js';

const OPEN = `${SQL.OPEN('c')} AND c.deleted_at IS NULL`;

const ROOM_SELECT = `
  SELECT r.id, r.room_number, r.capacity, r.notes, r.is_active, r.created_at, r.floor_id, r.block_id,
         f.floor_number, f.label AS floor_label,
         b.name AS block_name, b.code AS block_code,
         h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code,
         (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied,
         (SELECT count(*) FROM complaints c WHERE c.room_id = r.id AND ${OPEN}) AS open_complaints,
         (SELECT count(*) FROM complaints c WHERE c.room_id = r.id AND c.deleted_at IS NULL) AS total_complaints,
         q.id AS qr_id, q.token AS qr_token, q.status AS qr_status, q.version AS qr_version,
         q.scan_count AS qr_scan_count, q.created_at AS qr_created_at, q.last_scanned_at AS qr_last_scanned_at
    FROM rooms r
    JOIN floors f  ON f.id = r.floor_id
    JOIN blocks b  ON b.id = r.block_id
    JOIN hostels h ON h.id = b.hostel_id
    LEFT JOIN room_qr_codes q ON q.room_id = r.id AND q.status <> 'revoked'`;

export async function listRooms({ hostelId, blockId, floorId, search, occupancy, status, qrStatus, limit, offset }) {
  const where = ['r.deleted_at IS NULL', 'b.deleted_at IS NULL', 'h.deleted_at IS NULL'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (hostelId) where.push(`h.id = ${add(hostelId)}`);
  if (blockId) where.push(`b.id = ${add(blockId)}`);
  if (floorId) where.push(`f.id = ${add(floorId)}`);
  if (status) where.push(`r.is_active = ${add(status === 'active')}`);
  if (qrStatus === 'missing') where.push('q.id IS NULL');
  else if (qrStatus) where.push(`q.status = ${add(qrStatus)}`);
  if (search) {
    const p = add(likePattern(search));
    where.push(`(r.room_number ILIKE ${p} OR b.name ILIKE ${p} OR h.name ILIKE ${p} OR h.code ILIKE ${p})`);
  }
  const occupancyFilter = {
    empty: 'occupied = 0',
    available: 'occupied < capacity',
    full: 'occupied >= capacity',
  }[occupancy];

  const { rows } = await pool.query(
    `SELECT *, count(*) OVER () AS total_count FROM (${ROOM_SELECT} WHERE ${where.join(' AND ')}) rooms
      ${occupancyFilter ? `WHERE ${occupancyFilter}` : ''}
      ORDER BY hostel_name, block_code, floor_number, room_number
      LIMIT ${add(limit)} OFFSET ${add(offset)}`,
    params,
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export async function findRoom(roomId, db = pool) {
  const { rows } = await db.query(`${ROOM_SELECT} WHERE r.id = $1 AND r.deleted_at IS NULL`, [roomId]);
  return rows[0] ?? null;
}

export async function roomOccupants(roomId) {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.mobile, s.register_number, s.department, s.academic_year, ra.assigned_at, ra.source
       FROM room_assignments ra
       JOIN students s ON s.user_id = ra.student_id
       JOIN users u ON u.id = ra.student_id
      WHERE ra.room_id = $1 AND ra.vacated_at IS NULL
      ORDER BY ra.assigned_at`,
    [roomId],
  );
  return rows;
}

export async function roomHistory(roomId) {
  const { rows } = await pool.query(
    `SELECT ra.id, ra.assigned_at, ra.vacated_at, ra.source, ra.notes, u.id AS student_id, u.full_name, s.register_number,
            ab.full_name AS assigned_by_name
       FROM room_assignments ra
       JOIN students s ON s.user_id = ra.student_id
       JOIN users u ON u.id = ra.student_id
       LEFT JOIN users ab ON ab.id = ra.assigned_by
      WHERE ra.room_id = $1
      ORDER BY ra.assigned_at DESC
      LIMIT 50`,
    [roomId],
  );
  return rows;
}

export async function insertRoom({ blockId, floorId, roomNumber, capacity, notes }, db) {
  const { rows } = await db.query(
    'INSERT INTO rooms (block_id, floor_id, room_number, capacity, notes) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [blockId, floorId, roomNumber, capacity, notes],
  );
  return rows[0].id;
}

export async function insertQrCode(roomId, token, generatedBy, version, db) {
  await db.query(
    'INSERT INTO room_qr_codes (room_id, token, generated_by, version) VALUES ($1, $2, $3, $4)',
    [roomId, token, generatedBy, version],
  );
}

export async function existingRoomNumbers(blockId, numbers, db) {
  const { rows } = await db.query(
    'SELECT room_number FROM rooms WHERE block_id = $1 AND room_number = ANY($2::text[]) AND deleted_at IS NULL',
    [blockId, numbers],
  );
  return new Set(rows.map((row) => row.room_number));
}
