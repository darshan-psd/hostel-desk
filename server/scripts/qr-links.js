// Development helper: print each hostel's QR registration link (and the
// older per-room links, which still work).
import { closePool, pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';

try {
  const hostels = await pool.query(
    `SELECT h.code AS hostel, h.name, q.token
       FROM hostel_qr_codes q
       JOIN hostels h ON h.id = q.hostel_id
      WHERE q.status = 'active' AND h.deleted_at IS NULL
      ORDER BY h.code`,
  );
  console.log('Hostel QR codes (students scan one, then choose their floor and room):');
  console.table(
    hostels.rows.map((row) => ({ hostel: `${row.hostel} · ${row.name}`, link: `${env.appPublicUrl}/register/h/${row.token}` })),
  );

  const { rows } = await pool.query(
    `SELECT h.code AS hostel, b.code AS block, r.room_number, r.capacity,
            (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL) AS occupied,
            q.token
       FROM room_qr_codes q
       JOIN rooms r ON r.id = q.room_id
       JOIN blocks b ON b.id = r.block_id
       JOIN hostels h ON h.id = b.hostel_id
      WHERE q.status = 'active' AND r.deleted_at IS NULL
      ORDER BY h.code, b.code, r.room_number`,
  );
  console.log('Room QR codes:');
  console.table(
    rows.map((row) => ({
      room: `${row.hostel} · ${row.block} · ${row.room_number}`,
      beds: `${row.occupied}/${row.capacity}`,
      link: `${env.appPublicUrl}/register/r/${row.token}`,
    })),
  );
} finally {
  await closePool();
}
