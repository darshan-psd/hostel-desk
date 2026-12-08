import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

/**
 * Email outbox monitoring for admins: every queued notification email with its
 * delivery status, attempts and last error, plus manual retry of failed sends.
 * Message bodies and SMTP details are never returned — only metadata.
 */
export async function listEmailDeliveries(query) {
  const page = pagination(query, 20);
  const where = [`d.channel = 'email'`];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.status) where.push(`d.status = ${add(query.status)}`);
  if (query.type) where.push(`n.type = ${add(query.type)}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(d.destination ILIKE ${p} OR n.title ILIKE ${p} OR u.full_name ILIKE ${p})`);
  }
  if (query.from) where.push(`d.created_at >= ${dayStartSql(add(query.from))}`);
  if (query.to) where.push(`d.created_at < ${dayEndSql(add(query.to))}`);

  const [list, summary] = await Promise.all([
    pool.query(
      `SELECT d.id, d.destination, d.status, d.attempts, d.last_error, d.sent_at, d.created_at, d.updated_at,
              n.type, n.title, n.data->>'ticketId' AS ticket_id, u.full_name, u.role,
              count(*) OVER () AS total_count
         FROM notification_deliveries d
         JOIN notifications n ON n.id = d.notification_id
         JOIN users u ON u.id = n.user_id
        WHERE ${where.join(' AND ')}
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
      params,
    ),
    pool.query(
      `SELECT status, count(*) AS total FROM notification_deliveries WHERE channel = 'email' GROUP BY status`,
    ),
  ]);
  const counts = { pending: 0, sent: 0, failed: 0, skipped: 0 };
  for (const row of summary.rows) counts[row.status] = row.total;
  return {
    items: list.rows.map((row) => ({
      id: row.id,
      recipient: { fullName: row.full_name, role: row.role, email: row.destination },
      type: row.type,
      subject: row.title,
      ticketId: row.ticket_id,
      status: row.status,
      attempts: row.attempts,
      lastError: row.last_error,
      sentAt: row.sent_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    summary: counts,
    meta: pageMeta(page, list.rows[0]?.total_count ?? 0),
  };
}

/** Put a failed (or skipped) delivery back in the queue. */
export async function retryEmailDelivery(actor, id) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `UPDATE notification_deliveries SET status = 'pending', attempts = 0, last_error = NULL
        WHERE id = $1 AND channel = 'email' AND status IN ('failed', 'skipped')
        RETURNING id, destination`,
      [id],
    );
    if (!rows[0]) {
      const { rowCount } = await db.query(`SELECT 1 FROM notification_deliveries WHERE id = $1 AND channel = 'email'`, [id]);
      if (!rowCount) throw ApiError.notFound('Delivery not found.', 'NOT_FOUND');
      throw ApiError.conflict('Only failed or skipped emails can be retried.', 'NOT_RETRYABLE');
    }
    await recordAdminAction(db, actor, { action: 'email.retry', entityType: 'email_delivery', entityId: id, entityLabel: `Delivery #${id}` });
    return { id, status: 'pending' };
  });
}

export async function retryFailedEmailDeliveries(actor) {
  return withTransaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE notification_deliveries SET status = 'pending', attempts = 0, last_error = NULL
        WHERE channel = 'email' AND status = 'failed'`,
    );
    if (rowCount) {
      await recordAdminAction(db, actor, { action: 'email.retry_all', entityType: 'email_delivery', entityLabel: `${rowCount} failed email(s)`, next: { requeued: rowCount } });
    }
    return { requeued: rowCount };
  });
}
