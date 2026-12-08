import { recordAdminAction } from '../audit/audit.service.js';
import { pool } from '../../config/db.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

const SYSTEM = { id: null, fullName: 'System', role: 'system' };

/**
 * Append an outpass audit event. Pass the transaction's client so the entry
 * exists exactly when the change does.
 */
export async function audit(db, actor, action, { outpassId = null, ...metadata } = {}) {
  const who = actor ?? SYSTEM;
  await db.query(
    `INSERT INTO outpass_audit_logs (outpass_id, actor_id, actor_name, actor_role, action, metadata, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [outpassId, who.id, who.fullName, who.role, action, JSON.stringify(metadata), who.ip ?? null, who.userAgent ?? null],
  );
}

/** Configuration changes by an administrator also appear in the general audit log. */
export async function auditConfig(db, actor, action, { entityType, entityId, entityLabel, previous = null, next = null }) {
  await audit(db, actor, action, { entityType, entityId, entityLabel, previous, next });
  await recordAdminAction(db, actor, { action, entityType, entityId, entityLabel, previous, next });
}

export async function listAudit(query) {
  const page = pagination(query, 20);
  const params = [];
  const add = (value) => `$${params.push(value)}`;
  const where = [];
  if (query.outpassId) where.push(`l.outpass_id = ${add(query.outpassId)}`);
  if (query.action) where.push(`l.action = ${add(query.action)}`);
  if (query.role) where.push(`l.actor_role = ${add(query.role)}`);
  if (query.from) where.push(`l.created_at >= ${dayStartSql(add(query.from))}`);
  if (query.to) where.push(`l.created_at < ${dayEndSql(add(query.to))}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(l.actor_name ILIKE ${p} OR o.outpass_number ILIKE ${p} OR o.snapshot->>'studentName' ILIKE ${p} OR o.snapshot->>'registerNumber' ILIKE ${p})`);
  }
  const { rows } = await pool.query(
    `SELECT l.*, o.outpass_number, count(*) OVER () AS total_count
       FROM outpass_audit_logs l LEFT JOIN outpass_requests o ON o.id = l.outpass_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY l.created_at DESC, l.id DESC LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  const { rows: actions } = await pool.query('SELECT DISTINCT action FROM outpass_audit_logs ORDER BY action');
  return {
    items: rows.map((row) => ({
      id: row.id,
      outpassId: row.outpass_id,
      outpassNumber: row.outpass_number,
      actor: { id: row.actor_id, name: row.actor_name, role: row.actor_role },
      action: row.action,
      metadata: row.metadata,
      ipAddress: row.ip_address,
      createdAt: row.created_at,
    })),
    meta: { ...pageMeta(page, rows[0]?.total_count ?? 0), actions: actions.map((row) => row.action) },
  };
}
