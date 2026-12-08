import { pool } from '../../config/db.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

/** All student feedback, newest first, with a summary for the current filters. */
export async function listFeedback(query) {
  const page = pagination(query, 20);
  const where = ['TRUE'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.rating) where.push(`f.rating = ${add(query.rating)}`);
  if (query.staffId) where.push(`f.staff_id = ${add(query.staffId)}`);
  if (query.hostelId) where.push(`h.id = ${add(query.hostelId)}`);
  if (query.from) where.push(`f.created_at >= ${dayStartSql(add(query.from))}`);
  if (query.to) where.push(`f.created_at < ${dayEndSql(add(query.to))}`);

  const from = `
    FROM feedback f
    JOIN complaints c ON c.id = f.complaint_id
    JOIN users su ON su.id = f.student_id
    JOIN students s ON s.user_id = f.student_id
    JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
    LEFT JOIN users st ON st.id = f.staff_id
    WHERE ${where.join(' AND ')}`;

  const [list, stats] = await Promise.all([
    pool.query(
      `SELECT f.id, f.rating, f.comments, f.created_at, f.updated_at,
              c.id AS complaint_id, c.ticket_id, c.problem_title, c.custom_problem, c.category_name,
              su.full_name AS student_name, s.register_number, st.id AS staff_id, st.full_name AS staff_name,
              h.code AS hostel_code, b.name AS block_name, r.room_number,
              count(*) OVER () AS total_count
         ${from}
        ORDER BY f.created_at DESC
        LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
      params,
    ),
    pool.query(`SELECT f.rating, count(*) AS total ${from} GROUP BY f.rating`, params.slice(0, params.length - 2)),
  ]);

  const ratings = Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [rating, 0]));
  for (const row of stats.rows) ratings[row.rating] = row.total;
  const count = Object.values(ratings).reduce((a, b) => a + b, 0);
  const average = count ? Object.entries(ratings).reduce((sum, [rating, total]) => sum + rating * total, 0) / count : null;

  return {
    items: list.rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comments: row.comments,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      complaint: {
        id: row.complaint_id,
        ticketId: row.ticket_id,
        title: row.custom_problem || row.problem_title,
        categoryName: row.category_name,
        location: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`,
      },
      student: { name: row.student_name, registerNumber: row.register_number },
      staff: row.staff_id ? { id: row.staff_id, name: row.staff_name } : null,
    })),
    summary: { count, average: average === null ? null : Math.round(average * 100) / 100, ratings },
    meta: pageMeta(page, list.rows[0]?.total_count ?? 0),
  };
}
