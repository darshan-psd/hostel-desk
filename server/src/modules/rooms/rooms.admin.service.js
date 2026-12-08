import { env } from '../../config/env.js';
import { withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { generateToken } from '../../utils/tokens.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';
import { listComplaints } from '../complaints/complaints.query.js';
import { toListItem } from '../complaints/complaints.mapper.js';
import { findFloor } from '../hostels/hostels.repository.js';
import * as roomsAdminRepository from './rooms.admin.repository.js';
import * as roomsRepository from './rooms.repository.js';

const ROOM_UNIQUE = { rooms_block_number_key: ['roomNumber', 'This block already has a room with this number'] };

export const registrationUrl = (token) => `${env.appPublicUrl}/register/r/${token}`;

const roomLabel = (row) => `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`;

export function toRoomDto(row) {
  return {
    id: row.id,
    roomNumber: row.room_number,
    capacity: row.capacity,
    occupied: row.occupied,
    available: Math.max(0, row.capacity - row.occupied),
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    openComplaints: row.open_complaints,
    totalComplaints: row.total_complaints,
    location: {
      hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
      block: { id: row.block_id, name: row.block_name, code: row.block_code },
      floor: { id: row.floor_id, number: row.floor_number, label: row.floor_label },
    },
    qr: row.qr_id
      ? {
          id: row.qr_id,
          status: row.qr_status,
          version: row.qr_version,
          scanCount: row.qr_scan_count,
          generatedAt: row.qr_created_at,
          lastScannedAt: row.qr_last_scanned_at,
          registrationUrl: registrationUrl(row.qr_token),
        }
      : null,
  };
}

async function requireRoom(roomId, db) {
  const row = await roomsAdminRepository.findRoom(roomId, db);
  if (!row) throw ApiError.notFound('Room not found.', 'ROOM_NOT_FOUND');
  return row;
}

async function requireFloorForRooms(floorId, db) {
  const floor = await findFloor(floorId, db);
  if (!floor) throw ApiError.validation('Choose a floor.', { floorId: 'Choose an existing floor' });
  return floor;
}

export async function listRooms(query) {
  const page = pagination(query, 20);
  const { rows, total } = await roomsAdminRepository.listRooms({ ...query, limit: page.pageSize, offset: page.offset });
  return { items: rows.map(toRoomDto), meta: pageMeta(page, total) };
}

export async function getRoom(roomId) {
  const room = toRoomDto(await requireRoom(roomId));
  const [occupants, history, complaints] = await Promise.all([
    roomsAdminRepository.roomOccupants(roomId),
    roomsAdminRepository.roomHistory(roomId),
    listComplaints({ filters: { roomId }, sort: 'newest', limit: 25, offset: 0 }),
  ]);
  return {
    ...room,
    occupants: occupants.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      mobile: row.mobile,
      registerNumber: row.register_number,
      department: row.department,
      academicYear: row.academic_year,
      assignedAt: row.assigned_at,
      source: row.source,
    })),
    history: history.map((row) => ({
      id: row.id,
      student: { id: row.student_id, fullName: row.full_name, registerNumber: row.register_number },
      assignedAt: row.assigned_at,
      vacatedAt: row.vacated_at,
      source: row.source,
      notes: row.notes,
      assignedBy: row.assigned_by_name,
    })),
    complaints: complaints.rows.map(toListItem),
  };
}

export async function createRoom(actor, input) {
  const roomId = await withTransaction(async (db) => {
    const floor = await requireFloorForRooms(input.floorId, db);
    try {
      const id = await roomsAdminRepository.insertRoom({ ...input, blockId: floor.block_id }, db);
      await roomsAdminRepository.insertQrCode(id, generateToken(32), actor.id, 1, db);
      const row = await roomsAdminRepository.findRoom(id, db);
      await recordAdminAction(db, actor, {
        action: 'room.created',
        entityType: 'room',
        entityId: id,
        entityLabel: roomLabel(row),
        next: { roomNumber: row.room_number, capacity: row.capacity, floor: floor.label ?? floor.floor_number },
      });
      return id;
    } catch (err) {
      return rethrowUnique(err, ROOM_UNIQUE);
    }
  });
  return getRoom(roomId);
}

/** Create a run of rooms, e.g. 101–110, skipping numbers that already exist. */
export async function createRoomsInBulk(actor, { floorId, prefix, from, to, capacity }) {
  if (to < from) throw ApiError.validation('Check the range.', { to: '"To" must be greater than or equal to "From"' });
  if (to - from >= 100) throw ApiError.validation('Range too large.', { to: 'Create at most 100 rooms at a time' });
  return withTransaction(async (db) => {
    const floor = await requireFloorForRooms(floorId, db);
    const numbers = Array.from({ length: to - from + 1 }, (_, index) => `${prefix}${from + index}`.toUpperCase());
    if (numbers.some((number) => !/^[A-Z0-9-]{1,20}$/.test(number))) {
      throw ApiError.validation('Invalid room numbers.', { prefix: 'Room numbers may only use letters, numbers and dashes' });
    }
    const existing = await roomsAdminRepository.existingRoomNumbers(floor.block_id, numbers, db);
    const created = [];
    for (const roomNumber of numbers.filter((number) => !existing.has(number))) {
      const id = await roomsAdminRepository.insertRoom({ blockId: floor.block_id, floorId, roomNumber, capacity, notes: null }, db);
      await roomsAdminRepository.insertQrCode(id, generateToken(32), actor.id, 1, db);
      created.push(roomNumber);
    }
    await recordAdminAction(db, actor, {
      action: 'room.bulk_created',
      entityType: 'floor',
      entityId: floorId,
      entityLabel: `${floor.hostel_code} · ${floor.block_name} · ${floor.label ?? `Floor ${floor.floor_number}`}`,
      next: { created, skipped: [...existing], capacity },
    });
    return { created, skipped: [...existing] };
  });
}

export async function updateRoom(actor, roomId, input) {
  await withTransaction(async (db) => {
    const before = await requireRoom(roomId, db);
    if (input.capacity !== undefined && input.capacity < before.occupied) {
      throw ApiError.validation('Capacity too low.', {
        capacity: `${before.occupied} student(s) live here, so capacity can't be lower than that`,
      });
    }
    let floorId = before.floor_id;
    if (input.floorId && input.floorId !== before.floor_id) {
      const floor = await requireFloorForRooms(input.floorId, db);
      if (floor.block_id !== before.block_id) {
        throw ApiError.validation('Floor must be in the same block.', { floorId: 'Choose a floor in the same block' });
      }
      floorId = floor.id;
    }
    try {
      await db.query(
        `UPDATE rooms SET room_number = COALESCE($2, room_number), capacity = COALESCE($3, capacity),
                notes = CASE WHEN $5 THEN $4 ELSE notes END, is_active = COALESCE($6, is_active), floor_id = $7
          WHERE id = $1`,
        [roomId, input.roomNumber ?? null, input.capacity ?? null, input.notes ?? null, input.notes !== undefined, input.isActive ?? null, floorId],
      );
    } catch (err) {
      rethrowUnique(err, ROOM_UNIQUE);
    }
    const after = await requireRoom(roomId, db);
    const view = (row) => ({ roomNumber: row.room_number, capacity: row.capacity, notes: row.notes, isActive: row.is_active, floorId: row.floor_id });
    const changes = diff(view(before), view(after));
    if (changes) {
      await recordAdminAction(db, actor, { action: 'room.updated', entityType: 'room', entityId: roomId, entityLabel: roomLabel(after), ...changes });
    }
  });
  return getRoom(roomId);
}

// ─── Room assignments ───────────────────────────────────────────────────────

async function requireStudent(studentId, db) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, u.is_active, s.register_number, s.account_status
       FROM students s JOIN users u ON u.id = s.user_id WHERE s.user_id = $1 AND u.deleted_at IS NULL`,
    [studentId],
  );
  if (!rows[0]) throw ApiError.validation('Choose a student.', { studentId: 'Student not found' });
  return rows[0];
}

async function lockRoomWithSpace(roomId, db) {
  const room = await roomsRepository.lockRoomForAssignment(roomId, db);
  if (!room || room.deleted_at) throw ApiError.notFound('Room not found.', 'ROOM_NOT_FOUND');
  if (!room.is_active) throw ApiError.conflict('This room is inactive.', 'ROOM_INACTIVE');
  if (room.occupied >= room.capacity) throw ApiError.conflict('This room is already full.', 'ROOM_FULL');
  return room;
}

export async function assignStudent(actor, roomId, { studentId, notes }) {
  await withTransaction(async (db) => {
    const student = await requireStudent(studentId, db);
    if (student.account_status === 'deactivated') {
      throw ApiError.conflict(`${student.full_name}'s account is deactivated. Reactivate it before assigning a room.`, 'STUDENT_DEACTIVATED');
    }
    if (await roomsRepository.findCurrentAssignment(studentId, db)) {
      throw ApiError.conflict(`${student.full_name} already has a room. Use "Transfer" to move them.`, 'ALREADY_HAS_ROOM');
    }
    await lockRoomWithSpace(roomId, db);
    await roomsRepository.createAssignment({ studentId, roomId, source: 'admin_assignment', assignedBy: actor.id, notes }, db);
    const room = await requireRoom(roomId, db);
    await recordAdminAction(db, actor, {
      action: 'room.student_assigned',
      entityType: 'room',
      entityId: roomId,
      entityLabel: roomLabel(room),
      next: { student: `${student.full_name} (${student.register_number})` },
    });
  });
  return getRoom(roomId);
}

export async function transferStudent(actor, studentId, { roomId, notes }) {
  await withTransaction(async (db) => {
    const student = await requireStudent(studentId, db);
    const current = await roomsRepository.findCurrentAssignment(studentId, db);
    if (!current) throw ApiError.conflict(`${student.full_name} has no room yet. Assign one instead.`, 'NO_ROOM');
    if (current.room_id === roomId) throw ApiError.conflict('The student is already in this room.', 'SAME_ROOM');
    await lockRoomWithSpace(roomId, db);
    await db.query('UPDATE room_assignments SET vacated_at = now(), vacated_by = $2 WHERE id = $1', [current.id, actor.id]);
    await roomsRepository.createAssignment({ studentId, roomId, source: 'transfer', assignedBy: actor.id, notes }, db);
    const [from, to] = await Promise.all([requireRoom(current.room_id, db), requireRoom(roomId, db)]);
    await recordAdminAction(db, actor, {
      action: 'student.transferred',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${student.full_name} (${student.register_number})`,
      previous: { room: roomLabel(from) },
      next: { room: roomLabel(to) },
    });
  });
}

export async function vacateStudent(actor, studentId, { notes }) {
  await withTransaction(async (db) => {
    const student = await requireStudent(studentId, db);
    const current = await roomsRepository.findCurrentAssignment(studentId, db);
    if (!current) throw ApiError.conflict(`${student.full_name} has no room.`, 'NO_ROOM');
    await db.query(
      'UPDATE room_assignments SET vacated_at = now(), vacated_by = $2, notes = COALESCE($3, notes) WHERE id = $1',
      [current.id, actor.id, notes],
    );
    const room = await requireRoom(current.room_id, db);
    await recordAdminAction(db, actor, {
      action: 'student.vacated',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${student.full_name} (${student.register_number})`,
      previous: { room: roomLabel(room) },
      next: { room: null },
    });
  });
}

// ─── QR codes ───────────────────────────────────────────────────────────────

export async function listQrCodes(query) {
  return listRooms({ ...query, pageSize: query.pageSize ?? 48 });
}

/** Revoke the room's current code (if any) and issue a new one; old printouts stop working. */
export async function regenerateQr(actor, roomId) {
  await withTransaction(async (db) => {
    await db.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [roomId]);
    const room = await requireRoom(roomId, db);
    const { rows } = await db.query('SELECT coalesce(max(version), 0) AS version FROM room_qr_codes WHERE room_id = $1', [roomId]);
    await db.query(
      `UPDATE room_qr_codes SET status = 'revoked', revoked_at = now(), revoked_by = $2
        WHERE room_id = $1 AND status <> 'revoked'`,
      [roomId, actor.id],
    );
    await roomsAdminRepository.insertQrCode(roomId, generateToken(32), actor.id, rows[0].version + 1, db);
    await recordAdminAction(db, actor, {
      action: room.qr_id ? 'qr.regenerated' : 'qr.generated',
      entityType: 'room',
      entityId: roomId,
      entityLabel: roomLabel(room),
      previous: room.qr_id ? { version: room.qr_version } : null,
      next: { version: rows[0].version + 1 },
    });
  });
  return toRoomDto(await requireRoom(roomId));
}

export async function setQrStatus(actor, roomId, { status }) {
  await withTransaction(async (db) => {
    const room = await requireRoom(roomId, db);
    if (!room.qr_id) throw ApiError.conflict('This room has no QR code yet. Generate one first.', 'QR_MISSING');
    if (room.qr_status === status) return;
    await db.query('UPDATE room_qr_codes SET status = $2 WHERE id = $1', [room.qr_id, status]);
    await recordAdminAction(db, actor, {
      action: status === 'active' ? 'qr.activated' : 'qr.deactivated',
      entityType: 'room',
      entityId: roomId,
      entityLabel: roomLabel(room),
      previous: { status: room.qr_status },
      next: { status },
    });
  });
  return toRoomDto(await requireRoom(roomId));
}

export async function generateMissingQrCodes(actor) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT r.id FROM rooms r
        WHERE r.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM room_qr_codes q WHERE q.room_id = r.id AND q.status <> 'revoked')`,
    );
    for (const row of rows) {
      const version = await db.query('SELECT coalesce(max(version), 0) + 1 AS next FROM room_qr_codes WHERE room_id = $1', [row.id]);
      await roomsAdminRepository.insertQrCode(row.id, generateToken(32), actor.id, version.rows[0].next, db);
    }
    if (rows.length) {
      await recordAdminAction(db, actor, { action: 'qr.generated', entityType: 'room', next: { rooms: rows.length } });
    }
    return { generated: rows.length };
  });
}
