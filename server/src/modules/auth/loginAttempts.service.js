import { pool } from '../../config/db.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

/** Admin security view of recent sign-in attempts (successes and failures). */
export async function listLoginAttempts(query) {
  const page = pagination(query, 20);
  const where = ['TRUE'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.success !== undefined) where.push(`la.success = ${add(query.success)}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(la.identifier ILIKE ${p} OR u.full_name ILIKE ${p} OR la.ip_address ILIKE ${p})`);
  }
  if (query.from) where.push(`la.created_at >= ${dayStartSql(add(query.from))}`);
  if (query.to) where.push(`la.created_at < ${dayEndSql(add(query.to))}`);
  const { rows } = await pool.query(
    `SELECT la.id, la.identifier, la.success, la.reason, la.ip_address, la.user_agent, la.created_at,
            u.id AS user_id, u.full_name, u.role, count(*) OVER () AS total_count
       FROM login_attempts la LEFT JOIN users u ON u.id = la.user_id
      WHERE ${where.join(' AND ')}
      ORDER BY la.created_at DESC, la.id DESC
      LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      identifier: row.identifier,
      success: row.success,
      reason: row.reason,
      ip: row.ip_address,
      userAgent: row.user_agent,
      createdAt: row.created_at,
      user: row.user_id ? { id: row.user_id, fullName: row.full_name, role: row.role } : null,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}
