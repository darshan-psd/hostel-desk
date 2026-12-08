import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { WARDEN_JOINS, WARDEN_STATUS_SQL } from './outpass.access.js';
import { audit } from './outpass.audit.js';
import { WARDEN_TYPE } from './outpass.constants.js';

/** A warden's outpass notifications. Acknowledging is informational: nothing waits for it. */
const STATUS_FILTERS = { UNREAD: 'n.read_at IS NULL', ANY: 'TRUE' };

export async function listNotices(userId, query) {
  const page = pagination(query, 20);
  const params = [userId];
  const add = (value) => `$${params.push(value)}`;
  const where = ["x.recipient_id = $1", "x.recipient_role = 'warden'"];
  if (query.wardenStatus) where.push(STATUS_FILTERS[query.wardenStatus] ?? `${WARDEN_STATUS_SQL} = ${add(query.wardenStatus)}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(n.title ILIKE ${p} OR n.message ILIKE ${p} OR o.outpass_number ILIKE ${p})`);
  }
  const { rows } = await pool.query(
    `SELECT n.id, n.title, n.message, n.read_at, n.created_at, x.outpass_id, x.notification_type, x.acknowledged_at, o.outpass_number, ${WARDEN_STATUS_SQL} AS status,
            d.status AS email_status, count(*) OVER () AS total_count
       FROM outpass_notifications x ${WARDEN_JOINS} JOIN outpass_requests o ON o.id = x.outpass_id
      WHERE ${where.join(' AND ')} ORDER BY n.created_at DESC, n.id DESC LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return {
    items: rows.map((r) => ({
      id: r.id, title: r.title, message: r.message, outpassId: r.outpass_id, outpassNumber: r.outpass_number, status: r.status, emailStatus: r.email_status,
      readAt: r.read_at, acknowledgedAt: r.acknowledged_at, createdAt: r.created_at, canAcknowledge: r.notification_type === WARDEN_TYPE && !r.acknowledged_at,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}

export async function markNotice(actor, notificationId, { acknowledge }) {
  await withTransaction(async (db) => {
    const { rows } = await db.query(
      "SELECT * FROM outpass_notifications WHERE notification_id = $1 AND recipient_id = $2 AND recipient_role = 'warden' FOR UPDATE",
      [notificationId, actor.id],
    );
    if (!rows[0]) throw ApiError.notFound('Notification not found.', 'NOTIFICATION_NOT_FOUND');
    await db.query('UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1', [notificationId]);
    if (!acknowledge || rows[0].acknowledged_at) return;
    if (rows[0].notification_type !== WARDEN_TYPE) throw ApiError.conflict('This notification does not need to be acknowledged.', 'INVALID_TRANSITION');
    await db.query('UPDATE outpass_notifications SET acknowledged_at = now() WHERE id = $1', [rows[0].id]);
    await audit(db, actor, 'warden.acknowledged', { outpassId: rows[0].outpass_id, notificationId });
  });
}
