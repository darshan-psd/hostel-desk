import { env } from '../../config/env.js';
import { withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { generateToken } from '../../utils/tokens.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';
import * as hostelsRepository from './hostels.repository.js';

const HOSTEL_UNIQUE = {
  hostels_code_key: ['code', 'Another hostel already uses this code'],
  hostels_name_key: ['name', 'Another hostel already has this name'],
};
const BLOCK_UNIQUE = {
  blocks_hostel_code_key: ['code', 'This hostel already has a block with this code'],
  blocks_hostel_name_key: ['name', 'This hostel already has a block with this name'],
};
const FLOOR_UNIQUE = { floors_block_number_key: ['floorNumber', 'This block already has that floor'] };

const toHostelDto = (row) => ({
  id: row.id,
  name: row.name,
  code: row.code,
  hostelType: row.hostel_type,
  address: row.address,
  wardenName: row.warden_name,
  wardenPhone: row.warden_phone,
  description: row.description,
  isActive: row.is_active,
  createdAt: row.created_at,
  ...(row.block_count !== undefined
    ? {
        stats: {
          blocks: row.block_count,
          rooms: row.room_count,
          capacity: row.capacity,
          occupied: row.occupied,
          openComplaints: row.open_complaints,
        },
      }
    : {}),
});

const hostelView = (dto) => ({
  name: dto.name,
  code: dto.code,
  hostelType: dto.hostelType,
  address: dto.address,
  wardenName: dto.wardenName,
  wardenPhone: dto.wardenPhone,
  description: dto.description,
});

async function requireHostel(id, db) {
  const row = await hostelsRepository.findHostel(id, db);
  if (!row) throw ApiError.notFound('Hostel not found.', 'HOSTEL_NOT_FOUND');
  return row;
}
async function requireBlock(id, db) {
  const row = await hostelsRepository.findBlock(id, db);
  if (!row) throw ApiError.notFound('Block not found.', 'BLOCK_NOT_FOUND');
  return row;
}
async function requireFloor(id, db) {
  const row = await hostelsRepository.findFloor(id, db);
  if (!row) throw ApiError.notFound('Floor not found.', 'FLOOR_NOT_FOUND');
  return row;
}

// ─── Hostels ────────────────────────────────────────────────────────────────

export async function listHostels() {
  return (await hostelsRepository.listHostels()).map(toHostelDto);
}

export async function getHostel(id) {
  const hostel = await requireHostel(id);
  const summary = (await hostelsRepository.listHostels()).find((row) => row.id === id);
  const { blocks, floors, rooms } = await hostelsRepository.hostelStructure(id);
  return {
    ...toHostelDto(summary ?? hostel),
    blocks: blocks.map((block) => {
      const blockRooms = rooms.filter((room) => room.block_id === block.id);
      return {
        id: block.id,
        name: block.name,
        code: block.code,
        description: block.description,
        isActive: block.is_active,
        stats: {
          rooms: blockRooms.length,
          capacity: blockRooms.filter((room) => room.is_active).reduce((sum, room) => sum + room.capacity, 0),
          occupied: blockRooms.reduce((sum, room) => sum + room.occupied, 0),
        },
        floors: floors
          .filter((floor) => floor.block_id === block.id)
          .map((floor) => ({
            id: floor.id,
            floorNumber: floor.floor_number,
            label: floor.label,
            isActive: floor.is_active,
            rooms: blockRooms
              .filter((room) => room.floor_id === floor.id)
              .map((room) => ({
                id: room.id,
                roomNumber: room.room_number,
                capacity: room.capacity,
                occupied: room.occupied,
                openComplaints: room.open_complaints,
                isActive: room.is_active,
                qrStatus: room.qr_status ?? 'missing',
              })),
          })),
      };
    }),
  };
}

export async function createHostel(actor, input) {
  return withTransaction(async (db) => {
    try {
      const { rows } = await db.query(
        `INSERT INTO hostels (name, code, hostel_type, address, warden_name, warden_phone, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [input.name, input.code, input.hostelType, input.address, input.wardenName, input.wardenPhone, input.description],
      );
      const hostel = toHostelDto(rows[0]);
      await hostelsRepository.replaceHostelQrCode(hostel.id, generateToken(32), actor.id, db);
      await recordAdminAction(db, actor, {
        action: 'hostel.created',
        entityType: 'hostel',
        entityId: hostel.id,
        entityLabel: hostel.name,
        next: hostelView(hostel),
      });
      return hostel;
    } catch (err) {
      return rethrowUnique(err, HOSTEL_UNIQUE);
    }
  });
}

export async function updateHostel(actor, id, input) {
  return withTransaction(async (db) => {
    const before = toHostelDto(await requireHostel(id, db));
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE hostels SET name = $2, code = $3, hostel_type = $4, address = $5, warden_name = $6, warden_phone = $7, description = $8
          WHERE id = $1 RETURNING *`,
        [id, input.name, input.code, input.hostelType, input.address, input.wardenName, input.wardenPhone, input.description],
      );
      after = toHostelDto(rows[0]);
    } catch (err) {
      rethrowUnique(err, HOSTEL_UNIQUE);
    }
    const changes = diff(hostelView(before), hostelView(after));
    if (changes) {
      await recordAdminAction(db, actor, { action: 'hostel.updated', entityType: 'hostel', entityId: id, entityLabel: after.name, ...changes });
    }
    return after;
  });
}

export async function setHostelStatus(actor, id, { isActive }) {
  return withTransaction(async (db) => {
    const before = await requireHostel(id, db);
    const { rows } = await db.query('UPDATE hostels SET is_active = $2 WHERE id = $1 RETURNING *', [id, isActive]);
    if (before.is_active !== isActive) {
      await recordAdminAction(db, actor, {
        action: isActive ? 'hostel.activated' : 'hostel.deactivated',
        entityType: 'hostel',
        entityId: id,
        entityLabel: before.name,
        previous: { isActive: before.is_active },
        next: { isActive },
      });
    }
    return toHostelDto(rows[0]);
  });
}

// ─── Hostel QR codes ────────────────────────────────────────────────────────

export const hostelRegistrationUrl = (token) => `${env.appPublicUrl}/register/h/${token}`;

const toHostelQrDto = (row) => ({
  id: row.id,
  name: row.name,
  code: row.code,
  hostelType: row.hostel_type,
  isActive: row.is_active,
  stats: { floors: row.floor_count, rooms: row.room_count },
  qr: row.qr_id
    ? {
        id: row.qr_id,
        status: row.qr_status,
        version: row.qr_version,
        scanCount: row.qr_scan_count,
        generatedAt: row.qr_created_at,
        lastScannedAt: row.qr_last_scanned_at,
        registrationUrl: hostelRegistrationUrl(row.qr_token),
      }
    : null,
});

async function requireHostelQr(hostelId, db) {
  const row = await hostelsRepository.findHostelQr(hostelId, db);
  if (!row) throw ApiError.notFound('Hostel not found.', 'HOSTEL_NOT_FOUND');
  return row;
}

export async function listHostelQrCodes() {
  return (await hostelsRepository.listHostelQrCodes()).map(toHostelQrDto);
}

/** Revoke the hostel's current code (if any) and issue a new one; old printouts stop working. */
export async function regenerateHostelQr(actor, hostelId) {
  await withTransaction(async (db) => {
    await db.query('SELECT id FROM hostels WHERE id = $1 FOR UPDATE', [hostelId]);
    const hostel = await requireHostelQr(hostelId, db);
    const version = await hostelsRepository.replaceHostelQrCode(hostelId, generateToken(32), actor.id, db);
    await recordAdminAction(db, actor, {
      action: hostel.qr_id ? 'qr.regenerated' : 'qr.generated',
      entityType: 'hostel',
      entityId: hostelId,
      entityLabel: hostel.name,
      previous: hostel.qr_id ? { version: hostel.qr_version } : null,
      next: { version },
    });
  });
  return toHostelQrDto(await requireHostelQr(hostelId));
}

export async function setHostelQrStatus(actor, hostelId, { status }) {
  await withTransaction(async (db) => {
    const hostel = await requireHostelQr(hostelId, db);
    if (!hostel.qr_id) throw ApiError.conflict('This hostel has no QR code yet. Generate one first.', 'QR_MISSING');
    if (hostel.qr_status === status) return;
    await db.query('UPDATE hostel_qr_codes SET status = $2 WHERE id = $1', [hostel.qr_id, status]);
    await recordAdminAction(db, actor, {
      action: status === 'active' ? 'qr.activated' : 'qr.deactivated',
      entityType: 'hostel',
      entityId: hostelId,
      entityLabel: hostel.name,
      previous: { status: hostel.qr_status },
      next: { status },
    });
  });
  return toHostelQrDto(await requireHostelQr(hostelId));
}

// ─── Blocks ─────────────────────────────────────────────────────────────────

export async function getBlock(id) {
  const block = await requireBlock(id);
  const students = await hostelsRepository.blockStudents(id);
  return {
    id: block.id,
    name: block.name,
    code: block.code,
    hostel: { id: block.hostel_id, name: block.hostel_name, code: block.hostel_code },
    students: students.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      registerNumber: row.register_number,
      department: row.department,
      academicYear: row.academic_year,
      room: { id: row.room_id, roomNumber: row.room_number },
      assignedAt: row.assigned_at,
    })),
  };
}

export async function createBlock(actor, hostelId, input) {
  await withTransaction(async (db) => {
    const hostel = await requireHostel(hostelId, db);
    try {
      const { rows } = await db.query(
        'INSERT INTO blocks (hostel_id, name, code, description) VALUES ($1, $2, $3, $4) RETURNING *',
        [hostelId, input.name, input.code, input.description],
      );
      await recordAdminAction(db, actor, {
        action: 'block.created',
        entityType: 'block',
        entityId: rows[0].id,
        entityLabel: `${hostel.code} · ${rows[0].name}`,
        next: { name: rows[0].name, code: rows[0].code },
      });
    } catch (err) {
      rethrowUnique(err, BLOCK_UNIQUE);
    }
  });
}

export async function updateBlock(actor, id, input) {
  await withTransaction(async (db) => {
    const before = await requireBlock(id, db);
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE blocks SET name = COALESCE($2, name), code = COALESCE($3, code),
                description = CASE WHEN $5 THEN $4 ELSE description END, is_active = COALESCE($6, is_active)
          WHERE id = $1 RETURNING *`,
        [id, input.name ?? null, input.code ?? null, input.description ?? null, input.description !== undefined, input.isActive ?? null],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, BLOCK_UNIQUE);
    }
    const view = (row) => ({ name: row.name, code: row.code, description: row.description, isActive: row.is_active });
    const changes = diff(view(before), view(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'block.updated',
        entityType: 'block',
        entityId: id,
        entityLabel: `${before.hostel_code} · ${after.name}`,
        ...changes,
      });
    }
  });
}

export async function deleteBlock(actor, id) {
  await withTransaction(async (db) => {
    const block = await requireBlock(id, db);
    if ((await hostelsRepository.countActiveRooms('block_id', id, db)) > 0) {
      throw ApiError.conflict('This block still has rooms. Remove or deactivate its rooms first.', 'BLOCK_NOT_EMPTY');
    }
    await db.query('UPDATE floors SET deleted_at = now() WHERE block_id = $1 AND deleted_at IS NULL', [id]);
    await db.query('UPDATE blocks SET deleted_at = now() WHERE id = $1', [id]);
    await recordAdminAction(db, actor, {
      action: 'block.deleted',
      entityType: 'block',
      entityId: id,
      entityLabel: `${block.hostel_code} · ${block.name}`,
      previous: { name: block.name, code: block.code },
    });
  });
}

// ─── Floors ─────────────────────────────────────────────────────────────────

export async function createFloor(actor, blockId, input) {
  await withTransaction(async (db) => {
    const block = await requireBlock(blockId, db);
    try {
      const { rows } = await db.query(
        'INSERT INTO floors (block_id, floor_number, label) VALUES ($1, $2, $3) RETURNING *',
        [blockId, input.floorNumber, input.label],
      );
      await recordAdminAction(db, actor, {
        action: 'floor.created',
        entityType: 'floor',
        entityId: rows[0].id,
        entityLabel: `${block.hostel_code} · ${block.name} · ${rows[0].label ?? `Floor ${rows[0].floor_number}`}`,
        next: { floorNumber: rows[0].floor_number, label: rows[0].label },
      });
    } catch (err) {
      rethrowUnique(err, FLOOR_UNIQUE);
    }
  });
}

export async function updateFloor(actor, id, input) {
  await withTransaction(async (db) => {
    const before = await requireFloor(id, db);
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE floors SET floor_number = COALESCE($2, floor_number),
                label = CASE WHEN $4 THEN $3 ELSE label END, is_active = COALESCE($5, is_active)
          WHERE id = $1 RETURNING *`,
        [id, input.floorNumber ?? null, input.label ?? null, input.label !== undefined, input.isActive ?? null],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, FLOOR_UNIQUE);
    }
    const view = (row) => ({ floorNumber: row.floor_number, label: row.label, isActive: row.is_active });
    const changes = diff(view(before), view(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'floor.updated',
        entityType: 'floor',
        entityId: id,
        entityLabel: `${before.hostel_code} · ${before.block_name} · ${after.label ?? `Floor ${after.floor_number}`}`,
        ...changes,
      });
    }
  });
}

export async function deleteFloor(actor, id) {
  await withTransaction(async (db) => {
    const floor = await requireFloor(id, db);
    if ((await hostelsRepository.countActiveRooms('floor_id', id, db)) > 0) {
      throw ApiError.conflict('This floor still has rooms. Remove or move its rooms first.', 'FLOOR_NOT_EMPTY');
    }
    await db.query('UPDATE floors SET deleted_at = now() WHERE id = $1', [id]);
    await recordAdminAction(db, actor, {
      action: 'floor.deleted',
      entityType: 'floor',
      entityId: id,
      entityLabel: `${floor.hostel_code} · ${floor.block_name} · ${floor.label ?? `Floor ${floor.floor_number}`}`,
    });
  });
}
