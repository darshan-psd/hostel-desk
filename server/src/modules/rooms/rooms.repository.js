import { pool } from '../../config/db.js';

/**
 * Lock a room row for the rest of the transaction so concurrent assignments
 * can't both squeeze into the last bed. Returns capacity and current occupancy.
 * `occupied` includes beds reserved for roster students who have not registered
 * yet (manual entry / import), except the reservation of `exceptRegistryId`.
 */
export async function lockRoomForAssignment(roomId, db, { exceptRegistryId = null } = {}) {
  const { rows } = await db.query(
    'SELECT id, capacity, is_active, deleted_at FROM rooms WHERE id = $1 FOR UPDATE',
    [roomId],
  );
  const room = rows[0];
  if (!room) return null;
  const occupancy = await db.query(
    `SELECT (SELECT count(*) FROM room_assignments WHERE room_id = $1 AND vacated_at IS NULL)
          + (SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = $1 AND sr.is_active AND sr.id IS DISTINCT FROM $2
                AND NOT EXISTS (SELECT 1 FROM students sx WHERE sx.registry_id = sr.id OR sx.register_number = sr.register_number)) AS occupied`,
    [roomId, exceptRegistryId],
  );
  return { ...room, occupied: occupancy.rows[0].occupied };
}

export async function findCurrentAssignment(studentId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, room_id, assigned_at FROM room_assignments WHERE student_id = $1 AND vacated_at IS NULL',
    [studentId],
  );
  return rows[0] ?? null;
}

export async function createAssignment({ studentId, roomId, source, assignedBy = null, notes = null }, db) {
  const { rows } = await db.query(
    `INSERT INTO room_assignments (student_id, room_id, source, assigned_by, notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [studentId, roomId, source, assignedBy, notes],
  );
  return rows[0];
}
