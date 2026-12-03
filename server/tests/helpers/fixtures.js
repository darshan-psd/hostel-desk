import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { pool } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A real, decodable solid-colour PNG. */
export function makePng(width = 16, height = 16, [r, g, b] = [68, 76, 231]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat())]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function qrToken(hostelCode, blockCode, roomNumber) {
  const { rows } = await pool.query(
    `SELECT q.token FROM room_qr_codes q
       JOIN rooms r ON r.id = q.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE h.code = $1 AND b.code = $2 AND r.room_number = $3 AND q.status = 'active'`,
    [hostelCode, blockCode, roomNumber],
  );
  return rows[0].token;
}

export async function hostelQrToken(hostelCode) {
  const { rows } = await pool.query(
    `SELECT q.token FROM hostel_qr_codes q JOIN hostels h ON h.id = q.hostel_id
      WHERE h.code = $1 AND q.status = 'active'`,
    [hostelCode],
  );
  return rows[0].token;
}

export async function loginAs(app, identifier, password = 'Demo@12345') {
  const res = await request(app).post('/api/auth/login').send({ identifier, password });
  if (res.status !== 200) throw new Error(`login failed for ${identifier}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken;
}

/** Number of files currently in the test upload folder. */
export async function countStoredFiles() {
  async function walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return 0;
    }
    let total = 0;
    for (const entry of entries) {
      total += entry.isDirectory() ? await walk(path.join(dir, entry.name)) : 1;
    }
    return total;
  }
  return walk(env.uploadDir);
}

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });
