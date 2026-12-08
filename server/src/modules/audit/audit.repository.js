import { pool } from '../../config/db.js';
import { likePattern } from '../../utils/request.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

export async function insertAuditLog(entry, db = pool) {
  await db.query(
    `INSERT INTO admin_audit_logs
       (admin_id, admin_name, action, entity_type, entity_id, entity_label, previous_value, new_value, ip_address, user_agent, actor_role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      entry.adminId,
      entry.adminName,
      entry.action,
      entry.entityType,
      entry.entityId == null ? null : String(entry.entityId),
      entry.entityLabel ?? null,
      entry.previous == null ? null : JSON.stringify(entry.previous),
      entry.next == null ? null : JSON.stringify(entry.next),
      entry.ip ?? null,
      entry.userAgent ?? null,
      entry.actorRole ?? 'admin',
    ],
  );
}

export async function listAuditLogs({ adminId, actorRole, action, entityType, from, to, search, limit, offset }) {
  const where = [];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (adminId) where.push(`l.admin_id = ${add(adminId)}`);
  if (actorRole) where.push(`l.actor_role = ${add(actorRole)}`);
  if (action) where.push(`l.action = ${add(action)}`);
  if (entityType) where.push(`l.entity_type = ${add(entityType)}`);
  if (from) where.push(`l.created_at >= ${dayStartSql(add(from))}`);
  if (to) where.push(`l.created_at < ${dayEndSql(add(to))}`);
  if (search) {
    const pattern = add(likePattern(search));
    where.push(`(l.entity_label ILIKE ${pattern} OR l.admin_name ILIKE ${pattern} OR l.action ILIKE ${pattern} OR l.entity_id ILIKE ${pattern})`);
  }
  const { rows } = await pool.query(
    `SELECT l.*, count(*) OVER () AS total_count
       FROM admin_audit_logs l
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT ${add(limit)} OFFSET ${add(offset)}`,
    params,
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export async function auditFilterOptions() {
  const [actions, entities, admins] = await Promise.all([
    pool.query('SELECT DISTINCT action FROM admin_audit_logs ORDER BY action'),
    pool.query('SELECT DISTINCT entity_type FROM admin_audit_logs ORDER BY entity_type'),
    pool.query(`SELECT DISTINCT u.id, u.full_name FROM admin_audit_logs l JOIN users u ON u.id = l.admin_id ORDER BY u.full_name`),
  ]);
  return {
    actions: actions.rows.map((row) => row.action),
    entityTypes: entities.rows.map((row) => row.entity_type),
    admins: admins.rows.map((row) => ({ id: row.id, fullName: row.full_name })),
  };
}
