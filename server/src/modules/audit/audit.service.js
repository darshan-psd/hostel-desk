import { pageMeta, pagination } from '../../utils/request.js';
import * as auditRepository from './audit.repository.js';

/**
 * Record an important action by any management user (admin, warden, estate
 * manager, supervisor). Call it with the same transaction client as the change
 * itself, so the log entry exists exactly when the change does.
 *
 * @param {import('pg').PoolClient} db
 * @param {{ id: number, fullName: string, ip?: string, userAgent?: string }} actor
 * @param {{ action: string, entityType: string, entityId?: number|string, entityLabel?: string,
 *           previous?: object|null, next?: object|null }} entry
 */
export async function recordAdminAction(db, actor, entry) {
  await auditRepository.insertAuditLog(
    { ...entry, adminId: actor.id, adminName: actor.fullName, actorRole: actor.role ?? 'admin', ip: actor.ip, userAgent: actor.userAgent },
    db,
  );
}

/** Only the fields that changed, as { previous, next } — or null when nothing changed. */
export function diff(before, after, fields = Object.keys(after)) {
  const previous = {};
  const next = {};
  for (const field of fields) {
    if (after[field] === undefined) continue;
    const a = before?.[field] ?? null;
    const b = after[field] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      previous[field] = a;
      next[field] = b;
    }
  }
  return Object.keys(next).length ? { previous, next } : null;
}

export async function listAuditLogs(query) {
  const page = pagination(query, 25);
  const { rows, total } = await auditRepository.listAuditLogs({ ...query, limit: page.pageSize, offset: page.offset });
  return {
    items: rows.map((row) => ({
      id: row.id,
      admin: { id: row.admin_id, name: row.admin_name },
      actorRole: row.actor_role,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      entityLabel: row.entity_label,
      previousValue: row.previous_value,
      newValue: row.new_value,
      ipAddress: row.ip_address,
      createdAt: row.created_at,
    })),
    meta: pageMeta(page, total),
  };
}

export const auditFilterOptions = auditRepository.auditFilterOptions;
