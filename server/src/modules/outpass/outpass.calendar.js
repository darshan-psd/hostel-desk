import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern } from '../../utils/request.js';
import { auditConfig } from './outpass.audit.js';
import { dayTypeOf } from './outpass.workflow.js';

/**
 * University calendar administration. Rules only affect requests submitted
 * afterwards: each request stores the day type and rule it was routed by.
 */
const dto = (r) => ({
  id: r.id, name: r.name, ruleType: r.rule_type, weekday: r.weekday, startDate: r.start_date, endDate: r.end_date, dayType: r.day_type,
  category: r.category, notes: r.notes, isActive: r.is_active, updatedAt: r.updated_at,
});
const SELECT = "SELECT id, name, rule_type, weekday, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date, day_type, category, notes, is_active, updated_at FROM university_calendar";

export async function listRules(query = {}) {
  const params = [];
  const add = (v) => `$${params.push(v)}`;
  const where = ['deleted_at IS NULL'];
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(name ILIKE ${p} OR notes ILIKE ${p})`);
  }
  if (query.ruleType) where.push(`rule_type = ${add(query.ruleType)}`);
  if (query.dayType) where.push(`day_type = ${add(query.dayType)}`);
  if (query.active) where.push(`is_active = ${add(query.active === 'true')}`);
  if (query.from) where.push(`(rule_type = 'WEEKLY' OR end_date >= ${add(query.from)}::date)`);
  if (query.to) where.push(`(rule_type = 'WEEKLY' OR start_date <= ${add(query.to)}::date)`);
  const { rows } = await pool.query(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY rule_type DESC, weekday, start_date, id`, params);
  return rows.map(dto);
}

/** Every day of a month with its effective day type and rule. */
export async function monthView(month) {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const resolved = await Promise.all(dates.map((date) => dayTypeOf(date)));
  return resolved.map(({ date, dayType, rule }) => ({ date, weekday: new Date(`${date}T00:00:00Z`).getUTCDay(), dayType, rule }));
}

const columns = (input) => [
  input.name, input.ruleType, input.ruleType === 'WEEKLY' ? input.weekday : null,
  input.ruleType === 'DATE_RANGE' ? input.startDate : null, input.ruleType === 'DATE_RANGE' ? (input.endDate ?? input.startDate) : null,
  input.dayType, input.category, input.notes ?? null, input.isActive,
];
function rethrow(err) {
  if (err.code === '23505') throw ApiError.validation('Another active weekly rule exists for this weekday.', { weekday: 'This weekday already has an active rule' });
  if (err.code === '23514') throw ApiError.validation('Check the dates.', { endDate: 'A range can cover at most one year' });
  throw err;
}

export async function saveRule(actor, id, input) {
  return withTransaction(async (db) => {
    let before = null;
    if (id) {
      before = (await db.query(`${SELECT} WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id])).rows[0];
      if (!before) throw ApiError.notFound('Calendar entry not found.', 'CALENDAR_NOT_FOUND');
    }
    const values = columns(input);
    const { rows: [row] } = await (id
      ? db.query(
        `UPDATE university_calendar SET name = $2, rule_type = $3, weekday = $4, start_date = $5, end_date = $6, day_type = $7, category = $8, notes = $9, is_active = $10, updated_by = $11
          WHERE id = $1 RETURNING id`,
        [id, ...values, actor.id],
      )
      : db.query(
        `INSERT INTO university_calendar (name, rule_type, weekday, start_date, end_date, day_type, category, notes, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id`,
        [...values, actor.id],
      )).catch(rethrow);
    const saved = (await db.query(`${SELECT} WHERE id = $1`, [row.id])).rows[0];
    await auditConfig(db, actor, id ? 'calendar.updated' : 'calendar.created', { entityType: 'calendar', entityId: row.id, entityLabel: saved.name, previous: before && dto(before), next: dto(saved) });
    return dto(saved);
  });
}

/** Soft removal: the entry disappears from the calendar; requests already routed by it keep their record. */
export async function removeRule(actor, id) {
  await withTransaction(async (db) => {
    const { rows } = await db.query('UPDATE university_calendar SET deleted_at = now(), is_active = FALSE, updated_by = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING name', [id, actor.id]);
    if (!rows[0]) throw ApiError.notFound('Calendar entry not found.', 'CALENDAR_NOT_FOUND');
    await auditConfig(db, actor, 'calendar.removed', { entityType: 'calendar', entityId: id, entityLabel: rows[0].name });
  });
}
