import { pool } from '../../config/db.js';

/**
 * Insert notifications. Rows with a dedupe key that already exists for the user
 * are skipped (duplicate prevention), so they are not returned either.
 * @returns {Promise<Array<{ id: number, user_id: number, type: string }>>}
 */
export async function insertNotifications(rows, db = pool) {
  const inserted = [];
  for (const row of rows) {
    const result = await db.query(
      `INSERT INTO notifications (user_id, type, title, message, complaint_id, link, data, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING id, user_id, type`,
      [
        row.userId,
        row.type,
        row.title.slice(0, 160),
        row.message.slice(0, 1000),
        row.complaintId ?? null,
        row.link ?? null,
        JSON.stringify(row.data ?? {}),
        row.dedupeKey ?? null,
      ],
    );
    if (result.rows[0]) inserted.push(result.rows[0]);
  }
  return inserted;
}

/** Queue email copies of notifications (sent later by the delivery worker). */
export async function queueEmailDeliveries(notifications, db = pool) {
  if (!notifications.length) return 0;
  const { rowCount } = await db.query(
    `INSERT INTO notification_deliveries (notification_id, channel, destination, status)
     SELECT n.id, 'email', u.email, 'pending'
       FROM notifications n JOIN users u ON u.id = n.user_id
      WHERE n.id = ANY($1::int[]) AND u.is_active AND u.deleted_at IS NULL
     ON CONFLICT (notification_id, channel) DO NOTHING`,
    [notifications.map((notification) => notification.id)],
  );
  return rowCount;
}

/**
 * Active wardens covering the hostel/block, and estate managers whose department
 * and hostel scope include the complaint (no scope rows = all).
 */
export async function listResponsibleManagers({ hostelId, blockId, departmentId, roles }, db = pool) {
  const { rows } = await db.query(
    `SELECT DISTINCT u.id, m.role
       FROM management_staff m
       JOIN users u ON u.id = m.user_id
      WHERE u.is_active AND u.deleted_at IS NULL
        AND m.role = ANY($4::text[])
        AND (
              (m.role = 'warden' AND EXISTS (
                 SELECT 1 FROM management_hostel_scopes s
                  WHERE s.user_id = m.user_id AND s.hostel_id = $1 AND (s.block_id IS NULL OR s.block_id = $2)))
           OR (m.role = 'estate_manager'
               AND (NOT EXISTS (SELECT 1 FROM management_hostel_scopes s WHERE s.user_id = m.user_id)
                    OR EXISTS (SELECT 1 FROM management_hostel_scopes s
                                WHERE s.user_id = m.user_id AND s.hostel_id = $1 AND (s.block_id IS NULL OR s.block_id = $2)))
               AND (NOT EXISTS (SELECT 1 FROM management_department_scopes d WHERE d.user_id = m.user_id)
                    OR EXISTS (SELECT 1 FROM management_department_scopes d WHERE d.user_id = m.user_id AND d.department_id = $3)))
        )
      ORDER BY u.id`,
    [hostelId, blockId ?? null, departmentId ?? null, roles],
  );
  return rows;
}

export async function listActiveAdminIds(db = pool) {
  const { rows } = await db.query(
    `SELECT u.id FROM users u JOIN admins a ON a.user_id = u.id
      WHERE u.is_active AND u.deleted_at IS NULL`,
  );
  return rows.map((row) => row.id);
}

export async function listForUser(userId, { unreadOnly, limit, offset }) {
  const { rows } = await pool.query(
    `SELECT id, type, title, message, complaint_id, link, data, read_at, created_at, count(*) OVER () AS total_count
       FROM notifications
      WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''}
      ORDER BY created_at DESC, id DESC
      LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export async function unreadCount(userId) {
  const { rows } = await pool.query('SELECT count(*) AS total FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId]);
  return rows[0].total;
}

export async function markRead(userId, notificationId) {
  const { rowCount } = await pool.query(
    'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2',
    [notificationId, userId],
  );
  return rowCount > 0;
}

export async function markAllRead(userId) {
  const { rowCount } = await pool.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
  return rowCount;
}
