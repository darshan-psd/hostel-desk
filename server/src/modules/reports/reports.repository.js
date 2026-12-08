import { pool } from '../../config/db.js';
import { SQL } from '../../constants/complaints.js';
import { dayEndSql, dayStartSql, localSql } from '../../utils/time.js';

const OPEN = SQL.OPEN('c');
const DONE = `c.status IN ${SQL.DONE}`;

/**
 * Builds the shared WHERE clause for report queries.
 * Range filters apply to when complaints were raised; hostel narrows to one hostel.
 */
function scope({ from, to, hostelId }, alias = 'c') {
  const where = [`${alias}.deleted_at IS NULL`];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (from) where.push(`${alias}.created_at >= ${dayStartSql(add(from))}`);
  if (to) where.push(`${alias}.created_at < ${dayEndSql(add(to))}`);
  if (hostelId) where.push(`h.id = ${add(hostelId)}`);
  return { where: where.join(' AND '), params, add };
}

const BASE_FROM = `
  FROM complaints c
  JOIN rooms r ON r.id = c.room_id
  JOIN blocks b ON b.id = r.block_id
  JOIN hostels h ON h.id = b.hostel_id`;

export async function summary(filters) {
  const { where, params } = scope(filters);
  const { rows } = await pool.query(
    `SELECT count(*) AS total,
            count(*) FILTER (WHERE ${OPEN}) AS open,
            count(*) FILTER (WHERE c.status IN ('submitted', 'reviewed', 'reopened')) AS pending,
            count(*) FILTER (WHERE ${OPEN} AND c.due_at < now()) AS overdue,
            count(*) FILTER (WHERE ${OPEN} AND c.priority = 'high') AS high_open,
            count(*) FILTER (WHERE ${OPEN} AND c.priority = 'emergency') AS emergency_open,
            count(*) FILTER (WHERE c.priority = 'high') AS high_total,
            count(*) FILTER (WHERE c.priority = 'emergency') AS emergency_total,
            count(*) FILTER (WHERE ${DONE}) AS resolved,
            count(*) FILTER (WHERE c.status = 'closed') AS closed,
            count(*) FILTER (WHERE c.status IN ('rejected', 'cancelled')) AS rejected_cancelled,
            count(*) FILTER (WHERE c.reopen_count > 0) AS reopened,
            round(avg(extract(epoch FROM (c.resolved_at - c.created_at)) / 3600) FILTER (WHERE c.resolved_at IS NOT NULL)::numeric, 1)
              AS avg_resolution_hours
       ${BASE_FROM} WHERE ${where}`,
    params,
  );
  return rows[0];
}

export async function grouped(filters, dimension) {
  const dimensions = {
    category: { key: 'c.category_id', label: 'c.category_name' },
    hostel: { key: 'h.id', label: 'h.name' },
    block: { key: 'b.id', label: `h.code || ' · ' || b.name` },
    room: { key: 'r.id', label: `h.code || ' · ' || b.name || ' · ' || r.room_number` },
    priority: { key: 'c.priority', label: 'c.priority' },
  };
  const { key, label } = dimensions[dimension];
  const { where, params } = scope(filters);
  const { rows } = await pool.query(
    `SELECT ${key} AS id, ${label} AS name, count(*) AS total,
            count(*) FILTER (WHERE ${OPEN}) AS open,
            count(*) FILTER (WHERE ${DONE}) AS resolved,
            count(*) FILTER (WHERE ${OPEN} AND c.due_at < now()) AS overdue,
            round(avg(extract(epoch FROM (c.resolved_at - c.created_at)) / 3600) FILTER (WHERE c.resolved_at IS NOT NULL)::numeric, 1)
              AS avg_resolution_hours
       ${BASE_FROM} WHERE ${where}
      GROUP BY ${key}, ${label}
      ORDER BY total DESC, name
      LIMIT ${dimension === 'room' ? 15 : 100}`,
    params,
  );
  return rows;
}

export async function monthly(filters) {
  const { where, params, add } = scope(filters);
  const start = filters.from ? `date_trunc('month', ${add(filters.from)}::date::timestamp)` : `date_trunc('month', ${localSql('now()')}) - interval '11 months'`;
  const end = filters.to ? `date_trunc('month', ${add(filters.to)}::date::timestamp)` : `date_trunc('month', ${localSql('now()')})`;
  const { rows } = await pool.query(
    `WITH months AS (SELECT generate_series(${start}, ${end}, interval '1 month') AS month)
     SELECT to_char(m.month, 'YYYY-MM') AS month,
            (SELECT count(*) ${BASE_FROM} WHERE ${where} AND date_trunc('month', ${localSql('c.created_at')}) = m.month) AS submitted,
            (SELECT count(*) ${BASE_FROM} WHERE ${where} AND date_trunc('month', ${localSql('c.resolved_at')}) = m.month) AS resolved
       FROM months m ORDER BY m.month LIMIT 36`,
    params,
  );
  return rows;
}

export async function staffReport(filters) {
  const { where, params } = scope(filters);
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, ms.staff_code, sc.name AS category_name, u.is_active,
            count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status IN ('assigned', 'accepted', 'in_progress')) AS open,
            count(DISTINCT c.id) FILTER (WHERE a.ended_at IS NULL AND c.status = 'in_progress') AS in_progress,
            count(DISTINCT c.id) FILTER (WHERE a.completed_at IS NOT NULL) AS completed,
            count(DISTINCT c.id) FILTER (WHERE ${DONE} AND a.completed_at IS NOT NULL) AS resolved,
            round(avg(extract(epoch FROM (c.resolved_at - a.assigned_at)) / 3600)
              FILTER (WHERE c.resolved_at IS NOT NULL AND a.completed_at IS NOT NULL)::numeric, 1) AS avg_resolution_hours,
            (SELECT round(avg(f.rating)::numeric, 2) FROM feedback f WHERE f.staff_id = u.id) AS avg_rating
       FROM maintenance_staff ms
       JOIN users u ON u.id = ms.user_id
       LEFT JOIN complaint_categories sc ON sc.id = ms.category_id
       LEFT JOIN complaint_assignments a ON a.staff_id = u.id
       LEFT JOIN complaints c ON c.id = a.complaint_id
       LEFT JOIN rooms r ON r.id = c.room_id
       LEFT JOIN blocks b ON b.id = r.block_id
       LEFT JOIN hostels h ON h.id = b.hostel_id
      WHERE u.deleted_at IS NULL AND (c.id IS NULL OR (${where}))
      GROUP BY u.id, u.full_name, ms.staff_code, sc.name, u.is_active
      ORDER BY completed DESC, u.full_name`,
    params,
  );
  return rows;
}

export async function overdueList(filters, limit = 25) {
  const { where, params, add } = scope(filters);
  const { rows } = await pool.query(
    `SELECT c.id, c.ticket_id, c.problem_title, c.custom_problem, c.priority, c.status, c.created_at, c.due_at,
            h.code AS hostel_code, b.name AS block_name, r.room_number, su.full_name AS staff_name
       ${BASE_FROM}
       LEFT JOIN complaint_assignments a ON a.complaint_id = c.id AND a.ended_at IS NULL
       LEFT JOIN users su ON su.id = a.staff_id
      WHERE ${where} AND ${OPEN} AND c.due_at < now()
      ORDER BY c.due_at
      LIMIT ${add(limit)}`,
    params,
  );
  return rows;
}

export async function reopenedList(filters, limit = 25) {
  const { where, params, add } = scope(filters);
  const { rows } = await pool.query(
    `SELECT c.id, c.ticket_id, c.problem_title, c.custom_problem, c.priority, c.status, c.reopen_count, c.created_at,
            h.code AS hostel_code, b.name AS block_name, r.room_number
       ${BASE_FROM}
      WHERE ${where} AND c.reopen_count > 0
      ORDER BY c.reopen_count DESC, c.created_at DESC
      LIMIT ${add(limit)}`,
    params,
  );
  return rows;
}

export async function feedbackReport(filters) {
  const { where, params } = scope(filters);
  const [distribution, recent] = await Promise.all([
    pool.query(
      `SELECT f.rating, count(*) AS total
         FROM feedback f JOIN complaints c ON c.id = f.complaint_id
         JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
        WHERE ${where}
        GROUP BY f.rating`,
      params,
    ),
    pool.query(
      `SELECT f.id, f.rating, f.comments, f.created_at, c.id AS complaint_id, c.ticket_id, su.full_name AS student_name,
              st.full_name AS staff_name
         FROM feedback f JOIN complaints c ON c.id = f.complaint_id
         JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
         JOIN users su ON su.id = f.student_id
         LEFT JOIN users st ON st.id = f.staff_id
        WHERE ${where} AND f.comments IS NOT NULL
        ORDER BY f.created_at DESC LIMIT 10`,
      params,
    ),
  ]);
  return { distribution: distribution.rows, recent: recent.rows };
}
