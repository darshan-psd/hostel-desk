import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';
import { localSql } from '../../utils/time.js';

const OPEN = SQL.OPEN('c');

export async function statusCounts() {
  const { rows } = await pool.query('SELECT status, count(*) AS total FROM complaints WHERE deleted_at IS NULL GROUP BY status');
  return rows;
}

export async function priorityCounts({ openOnly = false } = {}) {
  const { rows } = await pool.query(
    `SELECT priority, count(*) AS total FROM complaints c
      WHERE c.deleted_at IS NULL ${openOnly ? `AND ${OPEN}` : ''} GROUP BY priority`,
  );
  return rows;
}

export async function overdueCount() {
  const { rows } = await pool.query(`SELECT count(*) AS total FROM complaints c WHERE c.deleted_at IS NULL AND ${OPEN} AND c.due_at < now()`);
  return rows[0].total;
}

export async function byCategory() {
  const { rows } = await pool.query(
    `SELECT cc.id, cc.name, count(*) AS total, count(*) FILTER (WHERE ${OPEN}) AS open
       FROM complaints c JOIN complaint_categories cc ON cc.id = c.category_id
      WHERE c.deleted_at IS NULL GROUP BY cc.id, cc.name ORDER BY total DESC`,
  );
  return rows;
}

export async function byHostel() {
  const { rows } = await pool.query(
    `SELECT h.id, h.name, h.code, count(c.id) AS total, count(c.id) FILTER (WHERE ${OPEN}) AS open
       FROM hostels h
       LEFT JOIN blocks b ON b.hostel_id = h.id
       LEFT JOIN rooms r ON r.block_id = b.id
       LEFT JOIN complaints c ON c.room_id = r.id AND c.deleted_at IS NULL
      WHERE h.deleted_at IS NULL
      GROUP BY h.id, h.name, h.code ORDER BY total DESC, h.name`,
  );
  return rows;
}

export async function byBlock(limit = 10) {
  const { rows } = await pool.query(
    `SELECT b.id, b.name, h.id AS hostel_id, h.code AS hostel_code, count(*) AS total, count(*) FILTER (WHERE ${OPEN}) AS open
       FROM complaints c JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE c.deleted_at IS NULL GROUP BY b.id, b.name, h.id, h.code ORDER BY total DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

/** Submitted vs resolved per month for the last `months` months (zero-filled). */
export async function monthlyTrend(months = 12) {
  const { rows } = await pool.query(
    `WITH months AS (
       SELECT generate_series(date_trunc('month', ${localSql('now()')}) - make_interval(months => $1::int - 1), date_trunc('month', ${localSql('now()')}), interval '1 month') AS month
     )
     SELECT to_char(m.month, 'YYYY-MM') AS month,
            (SELECT count(*) FROM complaints c WHERE c.deleted_at IS NULL AND date_trunc('month', ${localSql('c.created_at')}) = m.month) AS submitted,
            (SELECT count(*) FROM complaints c WHERE c.deleted_at IS NULL AND date_trunc('month', ${localSql('c.resolved_at')}) = m.month) AS resolved
       FROM months m ORDER BY m.month`,
    [months],
  );
  return rows;
}

export async function staffWorkload() {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, ms.staff_code, ms.availability,
            count(a.id) FILTER (WHERE c.status IN ('assigned', 'accepted')) AS waiting,
            count(a.id) FILTER (WHERE c.status = 'in_progress') AS in_progress,
            count(a.id) FILTER (WHERE c.status = 'admin_review') AS awaiting_review
       FROM maintenance_staff ms
       JOIN users u ON u.id = ms.user_id
       LEFT JOIN complaint_assignments a ON a.staff_id = u.id AND a.ended_at IS NULL
       LEFT JOIN complaints c ON c.id = a.complaint_id AND c.deleted_at IS NULL
      WHERE u.is_active AND u.deleted_at IS NULL
      GROUP BY u.id, u.full_name, ms.staff_code, ms.availability
      ORDER BY (count(a.id) FILTER (WHERE c.status IN ('assigned', 'accepted', 'in_progress'))) DESC, u.full_name`,
  );
  return rows;
}

export async function urgentOpen(limit = 6) {
  const { rows } = await pool.query(
    `SELECT c.id, c.ticket_id, c.problem_title, c.custom_problem, c.priority, c.status, c.created_at, c.due_at,
            (c.due_at < now()) AS is_overdue, h.code AS hostel_code, b.name AS block_name, r.room_number
       FROM complaints c JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE c.deleted_at IS NULL AND ${OPEN} AND (c.priority IN ('emergency', 'high') OR c.due_at < now())
      ORDER BY CASE c.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, c.created_at
      LIMIT $1`,
    [limit],
  );
  return rows;
}
