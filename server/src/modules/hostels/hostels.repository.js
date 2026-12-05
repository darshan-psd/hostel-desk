import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';

const OPEN = `${SQL.OPEN('c')} AND c.deleted_at IS NULL`;

export async function listHostels(db = pool) {
  const { rows } = await db.query(
    `SELECT h.*,
            (SELECT count(*) FROM blocks b WHERE b.hostel_id = h.id AND b.deleted_at IS NULL) AS block_count,
            (SELECT count(*) FROM rooms r JOIN blocks b ON b.id = r.block_id
              WHERE b.hostel_id = h.id AND r.deleted_at IS NULL AND b.deleted_at IS NULL) AS room_count,
            (SELECT coalesce(sum(r.capacity), 0) FROM rooms r JOIN blocks b ON b.id = r.block_id
              WHERE b.hostel_id = h.id AND r.deleted_at IS NULL AND r.is_active AND b.deleted_at IS NULL) AS capacity,
            (SELECT count(*) FROM room_assignments ra JOIN rooms r ON r.id = ra.room_id JOIN blocks b ON b.id = r.block_id
              WHERE b.hostel_id = h.id AND ra.vacated_at IS NULL) AS occupied,
            (SELECT count(*) FROM complaints c JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id
              WHERE b.hostel_id = h.id AND ${OPEN}) AS open_complaints
       FROM hostels h
      WHERE h.deleted_at IS NULL
      ORDER BY h.name`,
  );
  return rows;
}

export async function findHostel(id, db = pool) {
  const { rows } = await db.query('SELECT * FROM hostels WHERE id = $1 AND deleted_at IS NULL', [id]);
  return rows[0] ?? null;
}

/** Blocks, floors and rooms (with occupancy and QR status) of one hostel. */
export async function hostelStructure(hostelId) {
  const [blocks, floors, rooms] = await Promise.all([
    pool.query('SELECT * FROM blocks WHERE hostel_id = $1 AND deleted_at IS NULL ORDER BY code', [hostelId]),
    pool.query(
      `SELECT f.* FROM floors f JOIN blocks b ON b.id = f.block_id
        WHERE b.hostel_id = $1 AND f.deleted_at IS NULL AND b.deleted_at IS NULL
        ORDER BY f.floor_number`,
      [hostelId],
    ),
    pool.query(
      `SELECT r.id, r.block_id, r.floor_id, r.room_number, r.capacity, r.is_active, r.notes,
              (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied,
              (SELECT count(*) FROM complaints c WHERE c.room_id = r.id AND ${OPEN}) AS open_complaints,
              q.status AS qr_status
         FROM rooms r
         JOIN blocks b ON b.id = r.block_id
         LEFT JOIN room_qr_codes q ON q.room_id = r.id AND q.status <> 'revoked'
        WHERE b.hostel_id = $1 AND r.deleted_at IS NULL AND b.deleted_at IS NULL
        ORDER BY r.room_number`,
      [hostelId],
    ),
  ]);
  return { blocks: blocks.rows, floors: floors.rows, rooms: rooms.rows };
}

const HOSTEL_QR_SELECT = `
  SELECT h.id, h.name, h.code, h.hostel_type, h.is_active,
         q.id AS qr_id, q.token AS qr_token, q.status AS qr_status, q.version AS qr_version,
         q.scan_count AS qr_scan_count, q.created_at AS qr_created_at, q.last_scanned_at AS qr_last_scanned_at,
         (SELECT count(*) FROM floors f JOIN blocks b ON b.id = f.block_id
           WHERE b.hostel_id = h.id AND f.deleted_at IS NULL AND b.deleted_at IS NULL) AS floor_count,
         (SELECT count(*) FROM rooms r JOIN blocks b ON b.id = r.block_id
           WHERE b.hostel_id = h.id AND r.deleted_at IS NULL AND b.deleted_at IS NULL) AS room_count
    FROM hostels h
    LEFT JOIN hostel_qr_codes q ON q.hostel_id = h.id AND q.status <> 'revoked'`;

/** Every hostel with its current registration QR code (if any). */
export async function listHostelQrCodes(db = pool) {
  const { rows } = await db.query(`${HOSTEL_QR_SELECT} WHERE h.deleted_at IS NULL ORDER BY h.name`);
  return rows;
}

export async function findHostelQr(hostelId, db = pool) {
  const { rows } = await db.query(`${HOSTEL_QR_SELECT} WHERE h.id = $1 AND h.deleted_at IS NULL`, [hostelId]);
  return rows[0] ?? null;
}

/** Revoke the hostel's current code (if any) and issue a new one. Returns the new version. */
export async function replaceHostelQrCode(hostelId, token, actorId, db) {
  const { rows } = await db.query('SELECT coalesce(max(version), 0) + 1 AS next FROM hostel_qr_codes WHERE hostel_id = $1', [hostelId]);
  await db.query(
    `UPDATE hostel_qr_codes SET status = 'revoked', revoked_at = now(), revoked_by = $2
      WHERE hostel_id = $1 AND status <> 'revoked'`,
    [hostelId, actorId],
  );
  await db.query('INSERT INTO hostel_qr_codes (hostel_id, token, generated_by, version) VALUES ($1, $2, $3, $4)', [
    hostelId,
    token,
    actorId,
    rows[0].next,
  ]);
  return rows[0].next;
}

export async function findBlock(id, db = pool) {
  const { rows } = await db.query(
    `SELECT b.*, h.name AS hostel_name, h.code AS hostel_code
       FROM blocks b JOIN hostels h ON h.id = b.hostel_id
      WHERE b.id = $1 AND b.deleted_at IS NULL`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findFloor(id, db = pool) {
  const { rows } = await db.query(
    `SELECT f.*, b.name AS block_name, b.hostel_id, h.code AS hostel_code
       FROM floors f JOIN blocks b ON b.id = f.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE f.id = $1 AND f.deleted_at IS NULL`,
    [id],
  );
  return rows[0] ?? null;
}

export async function countActiveRooms(column, id, db = pool) {
  const allowed = { block_id: 'block_id', floor_id: 'floor_id' };
  const { rows } = await db.query(`SELECT count(*) AS total FROM rooms WHERE ${allowed[column]} = $1 AND deleted_at IS NULL`, [id]);
  return rows[0].total;
}

export async function blockStudents(blockId) {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, s.register_number, s.department, s.academic_year, r.id AS room_id, r.room_number, ra.assigned_at
       FROM room_assignments ra
       JOIN rooms r ON r.id = ra.room_id
       JOIN students s ON s.user_id = ra.student_id
       JOIN users u ON u.id = ra.student_id
      WHERE r.block_id = $1 AND ra.vacated_at IS NULL
      ORDER BY r.room_number, u.full_name`,
    [blockId],
  );
  return rows;
}
