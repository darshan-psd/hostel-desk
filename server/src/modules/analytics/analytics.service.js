import { pool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { SQL } from '../../constants/complaints.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { studentScopeSql } from '../access/scope.js';
import { getAnalyticsSettings } from '../settings/settings.service.js';
import { COMPLAINT_FROM, bounds, complaintWhere, filtersKey, normalizeFilters, params } from './analytics.filters.js';

/**
 * Reports & Analytics calculations. Everything comes from PostgreSQL; nothing
 * is cached in the database. Populations (see REPORTS_API.md → "Formulas"):
 *
 *   cohort    complaints CREATED in the period (matching the filters). Status
 *             KPIs, distributions, resolution rate and satisfaction use this
 *             population only, so numerator and denominator always match.
 *   resolved  complaints RESOLVED in the period (resolved_at in range) — used by
 *             the "resolved per day/week/month" trend lines only.
 *   staff     assignments MADE in the period.
 *   feedback  feedback SUBMITTED in the period.
 *
 * Status is the complaint's current status. Rejected / cancelled complaints are
 * excluded from the resolution-rate denominator. Missing timestamps are
 * excluded from averages (never counted as zero).
 */

// ─── Small helpers ──────────────────────────────────────────────────────────

const CACHE_MS = 60_000;
const cache = new Map();
async function cached(key, fresh, fn) {
  const hit = cache.get(key);
  if (!fresh && hit && hit.expires > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, expires: Date.now() + CACHE_MS });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}
const scopeKey = (scope) =>
  scope?.all ? 'all' : `${scope?.role}:${scope?.userId}:${JSON.stringify(scope?.hostels ?? null)}:${JSON.stringify(scope?.departmentIds ?? null)}`;

const pct = (num, den) => (den ? Math.round((num / den) * 1000) / 10 : null);
export const pctChange = (current, previous) =>
  current === null || current === undefined || previous === null || previous === undefined || previous === 0
    ? null
    : Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;

/** Cohort CTE: complaints created in the period, with the derived fields every aggregate needs. */
function cohort(filters, scope, period) {
  const p = params();
  const b = bounds(period, p.add);
  const where = complaintWhere(filters, scope, p.add);
  const cte = `
    base AS (
      SELECT c.id, c.ticket_id, c.status::text AS status, c.priority::text AS priority, c.created_at, c.resolved_at, c.due_at,
             c.reopen_count, c.escalation_level, c.escalated_at, c.category_id, c.category_name, c.room_id,
             h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, b.id AS block_id, b.name AS block_name,
             fl.id AS floor_id, fl.floor_number, r.room_number,
             (c.status IN ${SQL.DONE}) AS is_done,
             (c.status NOT IN ${SQL.TERMINAL}) AS is_open,
             (c.status IN ('rejected', 'cancelled')) AS is_void,
             (SELECT min(sh.created_at) FROM complaint_status_history sh
               WHERE sh.complaint_id = c.id AND sh.from_status IS NOT NULL AND sh.actor_role NOT IN ('student', 'system')) AS first_response_at,
             f.rating
        FROM ${COMPLAINT_FROM}
        LEFT JOIN feedback f ON f.complaint_id = c.id
       WHERE ${where} AND c.created_at >= ${b.t0} AND c.created_at < ${b.t1}
    )`;
  return { p, b, where, cte };
}

/** Aggregates over `base` (or a GROUP BY of it). */
const AGG = `
  count(*)::int AS total,
  count(*) FILTER (WHERE status = 'submitted')::int AS new,
  count(*) FILTER (WHERE status IN ('submitted', 'reviewed', 'reopened'))::int AS pending,
  count(*) FILTER (WHERE status IN ('assigned', 'accepted'))::int AS assigned,
  count(*) FILTER (WHERE status IN ('in_progress', 'completed', 'admin_review'))::int AS in_progress,
  count(*) FILTER (WHERE is_open)::int AS open,
  count(*) FILTER (WHERE is_done)::int AS resolved,
  count(*) FILTER (WHERE is_void)::int AS rejected_cancelled,
  count(*) FILTER (WHERE reopen_count > 0)::int AS reopened,
  count(*) FILTER (WHERE escalation_level > 0 OR escalated_at IS NOT NULL)::int AS escalated,
  count(*) FILTER (WHERE is_open AND due_at < now())::int AS overdue,
  count(*) FILTER (WHERE priority = 'emergency')::int AS critical,
  count(*) FILTER (WHERE priority IN ('high', 'emergency'))::int AS high_priority,
  round((avg(extract(epoch FROM first_response_at - created_at)) / 3600)::numeric, 1)::float AS avg_response_hours,
  round((avg(extract(epoch FROM resolved_at - created_at)) FILTER (WHERE is_done AND resolved_at IS NOT NULL) / 3600)::numeric, 1)::float AS avg_resolution_hours,
  count(*) FILTER (WHERE is_done AND resolved_at IS NOT NULL AND due_at IS NOT NULL)::int AS sla_eligible,
  count(*) FILTER (WHERE is_done AND resolved_at IS NOT NULL AND due_at IS NOT NULL AND resolved_at <= due_at)::int AS sla_met,
  round(avg(rating)::numeric, 2)::float AS satisfaction,
  count(rating)::int AS ratings`;

/** Rates derived from an AGG row. */
function withRates(row) {
  const eligible = row.total - row.rejected_cancelled;
  return {
    ...row,
    resolution_rate: pct(row.resolved, eligible),
    sla_compliance: pct(row.sla_met, row.sla_eligible),
    feedback_rate: pct(row.ratings, row.resolved),
  };
}

async function aggregate(filters, scope, period) {
  const { p, cte } = cohort(filters, scope, period);
  const { rows } = await pool.query(`WITH ${cte} SELECT ${AGG} FROM base`, p.values);
  return withRates(rows[0]);
}

// ─── KPI definitions (shared by the dashboard, PDFs and emails) ─────────────

export const KPI_DEFS = [
  { key: 'total', label: 'Total complaints', unit: '', better: null, info: 'Complaints raised in the selected period.' },
  { key: 'new', label: 'New complaints', unit: '', better: 'down', info: 'Raised in the period and still waiting for review (status Submitted).', drill: { status: 'submitted' } },
  { key: 'pending', label: 'Pending', unit: '', better: 'down', info: 'Waiting for action: Submitted, Under Review or Reopened.', drill: { group: 'awaitingAssignment' } },
  { key: 'assigned', label: 'Assigned', unit: '', better: null, info: 'Assigned or accepted by maintenance staff, work not started.', drill: { group: 'assigned' } },
  { key: 'in_progress', label: 'In progress', unit: '', better: null, info: 'Work in progress or awaiting supervisor verification.', drill: { status: 'in_progress,completed,admin_review' } },
  { key: 'resolved', label: 'Resolved', unit: '', better: 'up', info: 'Resolved, verified by the student, or closed.', drill: { group: 'resolved' } },
  { key: 'reopened', label: 'Reopened', unit: '', better: 'down', info: 'Complaints from this period reopened at least once.', drill: { reopened: 'true' } },
  { key: 'escalated', label: 'Escalated', unit: '', better: 'down', info: 'Complaints escalated at least once.' },
  { key: 'overdue', label: 'Overdue', unit: '', better: 'down', info: 'Still open and past the SLA due time now.', drill: { overdue: 'true' } },
  { key: 'students', label: 'Registered students', unit: '', better: null, info: 'Active students currently allotted a room (in your scope). A point-in-time count: no comparison.' },
  { key: 'staff', label: 'Active maintenance staff', unit: '', better: null, info: 'Active maintenance staff accounts. A point-in-time count: no comparison.' },
  { key: 'avg_response_hours', label: 'Avg response time', unit: 'h', better: 'down', info: 'Mean time from submission to the first action by management (hours).' },
  { key: 'avg_resolution_hours', label: 'Avg resolution time', unit: 'h', better: 'down', info: 'Mean time from submission to resolution, for resolved complaints (hours).' },
  { key: 'resolution_rate', label: 'Resolution rate', unit: '%', better: 'up', info: 'Resolved ÷ (raised − rejected/cancelled) × 100, for complaints raised in the period.' },
  { key: 'satisfaction', label: 'Satisfaction score', unit: '/5', better: 'up', info: 'Average student rating (1–5) for complaints raised in the period.' },
];

async function headcounts(filters, scope) {
  const p = params();
  const scoped = studentScopeSql(scope, p.add);
  const where = ['u.is_active', 'u.deleted_at IS NULL'];
  if (scoped) where.push(scoped);
  if (filters.hostelId) where.push(`h.id = ${p.add(filters.hostelId)}`);
  if (filters.blockId) where.push(`b.id = ${p.add(filters.blockId)}`);
  const staffWhere = ['su.is_active', 'su.deleted_at IS NULL'];
  if (scope?.role === 'estate_manager' && scope.departmentIds) staffWhere.push(`ms.department_id = ANY(${p.add(scope.departmentIds)}::int[])`);
  if (scope?.role === 'staff') staffWhere.push(`ms.user_id = ${p.add(scope.userId)}`);
  const { rows } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM students s JOIN users u ON u.id = s.user_id
          JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
          JOIN rooms r ON r.id = ra.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
         WHERE ${where.join(' AND ')}) AS students,
       (SELECT count(*)::int FROM maintenance_staff ms JOIN users su ON su.id = ms.user_id WHERE ${staffWhere.join(' AND ')}) AS staff`,
    p.values,
  );
  return rows[0];
}

export function buildKpis(current, previous, counts) {
  return KPI_DEFS.map((def) => {
    const value = def.key in counts ? counts[def.key] : current[def.key] ?? null;
    const prev = def.key in counts ? null : previous?.[def.key] ?? null;
    return { ...def, value, previous: prev, change: pctChange(value, prev) };
  });
}

// ─── Dashboard ──────────────────────────────────────────────────────────────

const granularity = ({ start, end }) => {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  return days <= 31 ? 'day' : days <= 183 ? 'week' : 'month';
};

async function trend(filters, scope, period) {
  const g = granularity(period);
  const { p, b, where, cte } = cohort(filters, scope, period);
  const { rows } = await pool.query(
    `WITH ${cte},
       series AS (
         SELECT generate_series(date_trunc('${g}', ${p.add(period.start)}::date), date_trunc('${g}', ${p.add(period.end)}::date), interval '1 ${g}')::date AS bucket
       ),
       created AS (
         SELECT date_trunc('${g}', created_at AT TIME ZONE ${b.tz})::date AS bucket, count(*)::int AS n FROM base GROUP BY 1
       ),
       done AS (
         SELECT date_trunc('${g}', c.resolved_at AT TIME ZONE ${b.tz})::date AS bucket, count(*)::int AS n,
                round((avg(extract(epoch FROM c.resolved_at - c.created_at)) / 3600)::numeric, 1)::float AS hours
           FROM ${COMPLAINT_FROM}
          WHERE ${where} AND c.status IN ${SQL.DONE} AND c.resolved_at >= ${b.t0} AND c.resolved_at < ${b.t1}
          GROUP BY 1
       )
     SELECT to_char(s.bucket, 'YYYY-MM-DD') AS bucket, COALESCE(created.n, 0) AS submitted, COALESCE(done.n, 0) AS resolved, done.hours AS avg_resolution_hours
       FROM series s LEFT JOIN created ON created.bucket = s.bucket LEFT JOIN done ON done.bucket = s.bucket
      ORDER BY s.bucket`,
    p.values,
  );
  return { granularity: g, points: rows };
}

async function distributions(filters, scope, period) {
  const { p, b, cte } = cohort(filters, scope, period);
  const q = (sql) => pool.query(`WITH ${cte} ${sql}`, p.values).then((r) => r.rows);
  const [status, priority, hostels, categories, heatmap, ratings] = await Promise.all([
    q(`SELECT status AS key, count(*)::int AS value FROM base GROUP BY 1 ORDER BY 2 DESC`),
    q(`SELECT priority AS key, count(*)::int AS value FROM base GROUP BY 1`),
    q(`SELECT hostel_id AS id, hostel_name AS name, count(*)::int AS total, count(*) FILTER (WHERE is_done)::int AS resolved,
              count(*) FILTER (WHERE is_open)::int AS pending, count(*) FILTER (WHERE is_open AND due_at < now())::int AS overdue
         FROM base GROUP BY 1, 2 ORDER BY total DESC, name LIMIT 20`),
    q(`SELECT category_id AS id, category_name AS name, count(*)::int AS total, count(*) FILTER (WHERE is_done)::int AS resolved,
              count(*) FILTER (WHERE is_open)::int AS pending
         FROM base GROUP BY 1, 2 ORDER BY total DESC, name LIMIT 20`),
    q(`SELECT extract(isodow FROM created_at AT TIME ZONE ${b.tz})::int AS dow, extract(hour FROM created_at AT TIME ZONE ${b.tz})::int AS hour, count(*)::int AS value
         FROM base GROUP BY 1, 2`),
    q(`SELECT rating, count(*)::int AS value FROM base WHERE rating IS NOT NULL GROUP BY 1`),
  ]);
  const ratingMap = Object.fromEntries(ratings.map((r) => [r.rating, r.value]));
  return {
    status,
    priority: ['emergency', 'high', 'medium', 'low'].map((key) => ({ key, value: priority.find((r) => r.key === key)?.value ?? 0 })),
    hostels,
    categories,
    heatmap,
    ratings: [5, 4, 3, 2, 1].map((rating) => ({ rating, value: ratingMap[rating] ?? 0 })),
  };
}

export async function getDashboard(rawFilters, scope, { fresh = false } = {}) {
  const filters = normalizeFilters(rawFilters);
  return cached(`dash:${scopeKey(scope)}:${filtersKey(filters)}:${filters.period.start}:${filters.period.end}`, fresh, async () => {
    const [current, previous, counts, trendData, dist, staff] = await Promise.all([
      aggregate(filters, scope, filters.period),
      aggregate(filters, scope, filters.previous),
      headcounts(filters, scope),
      trend(filters, scope, filters.period),
      distributions(filters, scope, filters.period),
      getStaffReport(filters, scope, { normalized: true }),
    ]);
    return {
      period: filters.period,
      previousPeriod: filters.previous,
      filters: publicFilters(filters),
      summary: current,
      previousSummary: previous,
      kpis: buildKpis(current, previous, counts),
      trend: trendData,
      ...dist,
      staff: staff.items.slice(0, 10),
      generatedAt: new Date().toISOString(),
    };
  });
}

const publicFilters = (f) => ({
  preset: f.preset,
  hostelId: f.hostelId ?? null,
  blockId: f.blockId ?? null,
  floorId: f.floorId ?? null,
  roomId: f.roomId ?? null,
  categoryId: f.categoryId ?? null,
  staffId: f.staffId ?? null,
  priority: f.priority ?? [],
  status: f.status ?? [],
});

// ─── Complaint report (server-side paging, sorting, search) ─────────────────

const SORTS = {
  created: 'c.created_at',
  ticket: 'c.ticket_id',
  priority: `array_position(ARRAY['emergency','high','medium','low'], c.priority::text)`,
  status: 'c.status::text',
  hostel: 'h.name',
  category: 'c.category_name',
  resolution: 'resolution_hours',
  response: 'response_hours',
};

export async function getComplaintReport(rawQuery, scope, { all = false } = {}) {
  const filters = normalizeFilters(rawQuery);
  const page = pagination(rawQuery, 20);
  const p = params();
  const b = bounds(filters.period, p.add);
  const where = [complaintWhere(filters, scope, p.add), `c.created_at >= ${b.t0}`, `c.created_at < ${b.t1}`];
  if (rawQuery.search?.trim()) {
    const term = p.add(likePattern(rawQuery.search.trim().slice(0, 100)));
    where.push(`(c.ticket_id ILIKE ${term} OR su.full_name ILIKE ${term} OR r.room_number ILIKE ${term} OR c.category_name ILIKE ${term}
                 OR c.problem_title ILIKE ${term} OR c.description ILIKE ${term})`);
  }
  if (rawQuery.overdue === 'true') where.push(`c.status NOT IN ${SQL.TERMINAL} AND c.due_at < now()`);
  if (rawQuery.escalated === 'true') where.push('(c.escalation_level > 0 OR c.escalated_at IS NOT NULL)');
  const sort = SORTS[rawQuery.sort] ?? SORTS.created;
  const dir = rawQuery.order === 'asc' ? 'ASC' : 'DESC';
  const limit = all ? Math.min(Number(rawQuery.limit) || 5000, 5000) : page.pageSize;
  const offset = all ? 0 : page.offset;
  const { rows } = await pool.query(
    `SELECT c.id, c.ticket_id, su.full_name AS student_name, h.name AS hostel_name, b.name AS block_name, fl.floor_number, r.room_number,
            c.category_name, COALESCE(c.custom_problem, c.problem_title) AS problem, c.description, c.priority::text AS priority, c.status::text AS status,
            sf.full_name AS staff_name, c.created_at, fr.first_response_at, c.resolved_at, c.due_at, c.reopen_count,
            c.escalation_level, c.escalated_at, f.rating, f.comments AS feedback_comment,
            (c.status NOT IN ${SQL.TERMINAL} AND c.due_at < now()) AS is_overdue,
            round((extract(epoch FROM fr.first_response_at - c.created_at) / 3600)::numeric, 1)::float AS response_hours,
            CASE WHEN c.status IN ${SQL.DONE} THEN round((extract(epoch FROM c.resolved_at - c.created_at) / 3600)::numeric, 1)::float END AS resolution_hours,
            count(*) OVER () AS total_count
       FROM ${COMPLAINT_FROM}
       JOIN users su ON su.id = c.student_id
       LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id AND ca.ended_at IS NULL
       LEFT JOIN users sf ON sf.id = ca.staff_id
       LEFT JOIN feedback f ON f.complaint_id = c.id
       LEFT JOIN LATERAL (
         SELECT min(sh.created_at) AS first_response_at FROM complaint_status_history sh
          WHERE sh.complaint_id = c.id AND sh.from_status IS NOT NULL AND sh.actor_role NOT IN ('student', 'system')
       ) fr ON TRUE
      WHERE ${where.join(' AND ')}
      ORDER BY ${sort} ${dir} NULLS LAST, c.id DESC
      LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}`,
    p.values,
  );
  const items = rows.map(({ total_count: _t, ...row }) => row);
  const summary = all ? null : await aggregate(filters, scope, filters.period);
  return { items, meta: pageMeta(all ? { page: 1, pageSize: limit } : page, rows[0]?.total_count ?? 0), summary, period: filters.period };
}

// ─── Hostel performance (drill-down hostel → block → floor → room) ──────────

const LEVELS = {
  hostel: { id: 'hostel_id', name: 'hostel_name', rid: 'h.id' },
  block: { id: 'block_id', name: `hostel_code || ' · ' || block_name`, rid: 'b.id' },
  floor: { id: 'floor_id', name: `hostel_code || ' · ' || block_name || ' · Floor ' || floor_number`, rid: 'fl.id' },
  room: { id: 'room_id', name: `hostel_code || ' · ' || block_name || ' · ' || room_number`, rid: 'r.id' },
};

export async function getHostelReport(rawQuery, scope) {
  const filters = normalizeFilters(rawQuery);
  const level = LEVELS[rawQuery.level] ? rawQuery.level : 'hostel';
  const L = LEVELS[level];
  const { p, cte } = cohort(filters, scope, filters.period);
  const [{ rows }, settings] = await Promise.all([
    pool.query(
      `WITH ${cte},
         residents AS (
           SELECT ${L.rid} AS id, count(*)::int AS n FROM room_assignments ra
             JOIN rooms r ON r.id = ra.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id JOIN floors fl ON fl.id = r.floor_id
            WHERE ra.vacated_at IS NULL GROUP BY 1
         )
       SELECT g.*, COALESCE(res.n, 0) AS residents FROM (
         SELECT ${L.id} AS id, ${L.name} AS name, ${AGG}, mode() WITHIN GROUP (ORDER BY category_name) AS top_issue
           FROM base GROUP BY 1, 2
       ) g LEFT JOIN residents res ON res.id = g.id
       ORDER BY g.total DESC, g.name LIMIT 200`,
      p.values,
    ),
    getAnalyticsSettings(),
  ]);
  const t = settings.attention;
  const items = rows.map((row) => {
    const r = withRates(row);
    const reasons = [];
    if (r.total && r.resolution_rate !== null && r.resolution_rate < t.minResolutionRate) reasons.push(`Resolution rate below ${t.minResolutionRate}%`);
    if (r.overdue >= t.maxOverdue) reasons.push(`${r.overdue} overdue complaints`);
    if (r.avg_resolution_hours !== null && r.avg_resolution_hours > t.maxAvgResolutionHours) reasons.push(`Avg resolution above ${t.maxAvgResolutionHours} h`);
    if (r.satisfaction !== null && r.satisfaction < t.minSatisfaction) reasons.push(`Satisfaction below ${t.minSatisfaction}`);
    return { ...r, per_100_residents: r.residents ? Math.round((r.total / r.residents) * 1000) / 10 : null, attention: reasons };
  });
  return { level, period: filters.period, thresholds: t, items };
}

// ─── Maintenance (category-wise) ────────────────────────────────────────────

export async function getMaintenanceReport(rawQuery, scope) {
  const filters = normalizeFilters(rawQuery);
  const settings = await getAnalyticsSettings();
  const recurringLevel = settings.recurring.level === 'block' ? 'block' : 'room';
  const loc = recurringLevel === 'block' ? `hostel_code || ' · ' || block_name` : `hostel_code || ' · ' || block_name || ' · ' || room_number`;
  const { p, cte } = cohort(filters, scope, filters.period);
  // A validated integer, inlined (an unreferenced bind parameter would break the other queries).
  const minCount = Math.max(2, Math.trunc(Number(settings.recurring.minCount)) || 2);
  const mp = params();
  const tz = mp.add(env.APP_TIMEZONE);
  const mwhere = complaintWhere(filters, scope, mp.add);
  const monthEnd = mp.add(filters.period.end);
  const q = (sql) => pool.query(`WITH ${cte} ${sql}`, p.values).then((r) => r.rows);
  const [categories, recurring, locations, highPriority, monthly] = await Promise.all([
    q(`SELECT category_id AS id, category_name AS name, ${AGG},
              (SELECT count(*)::int FROM (SELECT 1 FROM base b2 WHERE b2.category_id = base.category_id
                 GROUP BY ${recurringLevel === 'block' ? 'b2.block_id' : 'b2.room_id'} HAVING count(*) >= ${minCount}) x) AS recurring_locations
         FROM base GROUP BY category_id, category_name ORDER BY total DESC, name`),
    q(`SELECT ${loc} AS location, category_name AS category, count(*)::int AS total, max(created_at) AS last_reported,
              count(*) FILTER (WHERE is_open)::int AS open
         FROM base GROUP BY 1, 2 HAVING count(*) >= ${minCount} ORDER BY total DESC, last_reported DESC LIMIT 25`),
    q(`SELECT hostel_code || ' · ' || block_name || ' · ' || room_number AS location, count(*)::int AS total,
              mode() WITHIN GROUP (ORDER BY category_name) AS top_issue
         FROM base GROUP BY room_id, 1 ORDER BY total DESC, location LIMIT 10`),
    q(`SELECT id, ticket_id, category_name, priority, status, hostel_code || ' · ' || block_name || ' · ' || room_number AS location, created_at, due_at,
              (due_at < now()) AS is_overdue
         FROM base WHERE is_open AND priority IN ('high', 'emergency')
         ORDER BY array_position(ARRAY['emergency','high'], priority), created_at LIMIT 25`),
    // Twelve calendar months ending with the period's month (complaints matching the filters, any creation date).
    pool.query(
      `WITH months AS (
         SELECT generate_series(date_trunc('month', ${monthEnd}::date) - interval '11 months', date_trunc('month', ${monthEnd}::date), interval '1 month')::date AS m
       )
       SELECT to_char(m, 'YYYY-MM') AS month,
              (SELECT count(*)::int FROM ${COMPLAINT_FROM} WHERE ${mwhere}
                 AND c.created_at >= (m::timestamp AT TIME ZONE ${tz}) AND c.created_at < ((m + interval '1 month')::timestamp AT TIME ZONE ${tz})) AS submitted,
              (SELECT count(*)::int FROM ${COMPLAINT_FROM} WHERE ${mwhere} AND c.status IN ${SQL.DONE}
                 AND c.resolved_at >= (m::timestamp AT TIME ZONE ${tz}) AND c.resolved_at < ((m + interval '1 month')::timestamp AT TIME ZONE ${tz})) AS completed
         FROM months ORDER BY m`,
      mp.values,
    ).then((r) => r.rows),
  ]);
  const items = categories.map(withRates);
  const totals = items.reduce((acc, row) => ({ total: acc.total + row.total, resolved: acc.resolved + row.resolved, open: acc.open + row.open }), { total: 0, resolved: 0, open: 0 });
  return {
    period: filters.period,
    criteria: { recurring: { minCount, level: recurringLevel } },
    totals: { ...totals, recurring: recurring.reduce((sum, r) => sum + r.total, 0) },
    categories: items,
    recurring,
    locations,
    highPriority,
    monthly,
  };
}

// ─── Staff performance (assignments made in the period) ─────────────────────

export async function getStaffReport(rawQuery, scope, { normalized = false } = {}) {
  const filters = normalized ? rawQuery : normalizeFilters(rawQuery);
  const p = params();
  const b = bounds(filters.period, p.add);
  const where = complaintWhere(filters, scope, p.add);
  const self = scope?.role === 'staff' ? `AND a.staff_id = ${p.add(scope.userId)}` : '';
  const { rows } = await pool.query(
    `WITH asg AS (
       SELECT a.id, a.staff_id, a.complaint_id, a.assigned_at, a.accepted_at, a.completed_at, a.ended_at, c.due_at, c.reopen_count
         FROM complaint_assignments a JOIN (${COMPLAINT_FROM}) ON c.id = a.complaint_id
        WHERE ${where} ${self} AND a.assigned_at >= ${b.t0} AND a.assigned_at < ${b.t1}
     )
     SELECT u.id, u.full_name AS name, ms.staff_code, ms.availability, d.name AS department,
            count(*)::int AS assigned,
            count(*) FILTER (WHERE asg.completed_at IS NOT NULL)::int AS completed,
            count(*) FILTER (WHERE asg.completed_at IS NULL AND asg.ended_at IS NULL)::int AS pending,
            count(*) FILTER (WHERE asg.completed_at IS NULL AND asg.ended_at IS NULL AND asg.due_at < now())::int AS overdue,
            count(*) FILTER (WHERE asg.completed_at IS NULL AND asg.ended_at IS NOT NULL)::int AS reassigned,
            round((avg(extract(epoch FROM asg.accepted_at - asg.assigned_at)) / 3600)::numeric, 1)::float AS avg_response_hours,
            round((avg(extract(epoch FROM asg.completed_at - asg.assigned_at)) / 3600)::numeric, 1)::float AS avg_resolution_hours,
            count(*) FILTER (WHERE asg.completed_at IS NOT NULL AND asg.due_at IS NOT NULL)::int AS sla_eligible,
            count(*) FILTER (WHERE asg.completed_at IS NOT NULL AND asg.due_at IS NOT NULL AND asg.completed_at <= asg.due_at)::int AS sla_met,
            count(DISTINCT asg.complaint_id) FILTER (WHERE asg.completed_at IS NOT NULL AND asg.reopen_count > 0)::int AS reopened,
            (SELECT round(avg(f.rating)::numeric, 2)::float FROM feedback f WHERE f.staff_id = u.id AND f.complaint_id IN (SELECT complaint_id FROM asg a2 WHERE a2.staff_id = u.id)) AS satisfaction,
            (SELECT count(*)::int FROM complaint_assignments w WHERE w.staff_id = u.id AND w.ended_at IS NULL AND w.completed_at IS NULL) AS workload
       FROM asg JOIN users u ON u.id = asg.staff_id JOIN maintenance_staff ms ON ms.user_id = u.id
       LEFT JOIN departments d ON d.id = ms.department_id
      GROUP BY u.id, u.full_name, ms.staff_code, ms.availability, d.name
      ORDER BY completed DESC, assigned DESC, name`,
    p.values,
  );
  const items = rows.map((row) => ({
    ...row,
    // Reassigned-away work is not counted against the staff member.
    completion_rate: pct(row.completed, row.assigned - row.reassigned),
    sla_compliance: pct(row.sla_met, row.sla_eligible),
  }));
  const team = items.reduce(
    (acc, r) => ({ assigned: acc.assigned + r.assigned, completed: acc.completed + r.completed, pending: acc.pending + r.pending,
      overdue: acc.overdue + r.overdue, reassigned: acc.reassigned + r.reassigned, workload: acc.workload + r.workload }),
    { assigned: 0, completed: 0, pending: 0, overdue: 0, reassigned: 0, workload: 0 },
  );
  team.completion_rate = pct(team.completed, team.assigned - team.reassigned);
  return { period: filters.period, team, items };
}

// ─── Student feedback (feedback submitted in the period; no student identity) ─

export async function getFeedbackReport(rawQuery, scope) {
  const filters = normalizeFilters(rawQuery);
  const p = params();
  const b = bounds(filters.period, p.add);
  const where = complaintWhere(filters, scope, p.add);
  const fb = `fb AS (
      SELECT f.rating, f.comments, f.created_at, f.staff_id, c.id AS complaint_id, c.ticket_id, c.category_name, h.id AS hostel_id, h.name AS hostel_name
        FROM feedback f JOIN (${COMPLAINT_FROM}) ON c.id = f.complaint_id
       WHERE ${where} AND f.created_at >= ${b.t0} AND f.created_at < ${b.t1})`;
  const q = (sql) => pool.query(`WITH ${fb} ${sql}`, p.values).then((r) => r.rows);
  const group = (key, label, join = '') =>
    q(`SELECT ${key} AS id, ${label} AS name, count(*)::int AS total, round(avg(rating)::numeric, 2)::float AS avg_rating,
              count(*) FILTER (WHERE rating >= 4)::int AS positive, count(*) FILTER (WHERE rating <= 2)::int AS negative
         FROM fb ${join} GROUP BY 1, 2 ORDER BY total DESC, name LIMIT 50`);
  const [summary, dist, byHostel, byStaff, byCategory, comments, rate] = await Promise.all([
    q(`SELECT count(*)::int AS total, round(avg(rating)::numeric, 2)::float AS avg_rating,
              count(*) FILTER (WHERE rating >= 4)::int AS positive, count(*) FILTER (WHERE rating = 3)::int AS neutral,
              count(*) FILTER (WHERE rating <= 2)::int AS negative FROM fb`),
    q(`SELECT rating, count(*)::int AS value FROM fb GROUP BY 1`),
    group('hostel_id', 'hostel_name'),
    group('fb.staff_id', `COALESCE(u.full_name, 'Unassigned')`, 'LEFT JOIN users u ON u.id = fb.staff_id'),
    group('category_name', 'category_name'),
    q(`SELECT ticket_id, hostel_name, category_name, rating, left(comments, 300) AS comments, created_at
         FROM fb WHERE comments IS NOT NULL AND btrim(comments) <> '' ORDER BY created_at DESC LIMIT 25`),
    // Response rate: share of complaints resolved in the period (same filters) that have feedback.
    pool.query(
      `SELECT count(*)::int AS resolved, count(f.id)::int AS with_feedback
         FROM ${COMPLAINT_FROM} LEFT JOIN feedback f ON f.complaint_id = c.id
        WHERE ${where} AND c.status IN ${SQL.DONE} AND c.resolved_at >= ${b.t0} AND c.resolved_at < ${b.t1}`,
      p.values,
    ).then((r) => r.rows[0]),
  ]);
  const ratingMap = Object.fromEntries(dist.map((r) => [r.rating, r.value]));
  return {
    period: filters.period,
    summary: { ...summary[0], response_rate: pct(rate.with_feedback, rate.resolved), resolved: rate.resolved, with_feedback: rate.with_feedback },
    ratings: [5, 4, 3, 2, 1].map((rating) => ({ rating, value: ratingMap[rating] ?? 0 })),
    byHostel,
    byStaff,
    byCategory,
    comments,
  };
}

/** Filter options (hostels, blocks, floors, rooms, categories, staff) within the caller's scope. */
export async function getFilterOptions(scope) {
  const p = params();
  const isStaff = scope?.role === 'staff';
  const scoped = studentScopeSql(scope, p.add);
  // Maintenance staff filter their own work by category only; they don't get the hostel layout or their colleagues.
  const loc = isStaff ? 'AND FALSE' : scoped ? `AND ${scoped}` : '';
  const staffWhere = isStaff ? `AND ms.user_id = ${p.add(scope.userId)}` : '';
  const { rows } = await pool.query(
    `SELECT
       (SELECT COALESCE(json_agg(x ORDER BY x.name), '[]') FROM (SELECT DISTINCT h.id, h.name FROM hostels h JOIN blocks b ON b.hostel_id = h.id WHERE h.deleted_at IS NULL ${loc}) x) AS hostels,
       (SELECT COALESCE(json_agg(x ORDER BY x.name), '[]') FROM (SELECT b.id, b.hostel_id AS "hostelId", h.code || ' · ' || b.name AS name FROM blocks b JOIN hostels h ON h.id = b.hostel_id WHERE b.deleted_at IS NULL ${loc}) x) AS blocks,
       (SELECT COALESCE(json_agg(x ORDER BY x.name), '[]') FROM (SELECT fl.id, fl.block_id AS "blockId", 'Floor ' || fl.floor_number AS name FROM floors fl JOIN blocks b ON b.id = fl.block_id JOIN hostels h ON h.id = b.hostel_id WHERE fl.deleted_at IS NULL ${loc}) x) AS floors,
       (SELECT COALESCE(json_agg(x ORDER BY x.id), '[]') FROM (SELECT id, name FROM complaint_categories WHERE deleted_at IS NULL) x) AS categories,
       (SELECT COALESCE(json_agg(x ORDER BY x.name), '[]') FROM (SELECT u.id, u.full_name AS name FROM maintenance_staff ms JOIN users u ON u.id = ms.user_id WHERE u.deleted_at IS NULL ${staffWhere}) x) AS staff`,
    p.values,
  );
  return rows[0];
}

/** Rooms of one floor (loaded on demand so the options payload stays small). */
export async function getRoomOptions(scope, floorId) {
  const p = params();
  const scoped = studentScopeSql(scope, p.add);
  const { rows } = await pool.query(
    `SELECT r.id, r.room_number AS name FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
      WHERE r.deleted_at IS NULL AND r.floor_id = ${p.add(floorId)} ${scoped ? `AND ${scoped}` : ''} ORDER BY r.room_number LIMIT 500`,
    p.values,
  );
  return rows;
}

export function clearAnalyticsCache() {
  cache.clear();
}
