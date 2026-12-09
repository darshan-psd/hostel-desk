import { pool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { COMPLAINT_STATUSES, DONE_STATUSES, OPEN_STATUSES, PRIORITIES } from '../../constants/complaints.js';
import { ROLES, ROLE_LABELS } from '../../constants/roles.js';
import { complaintScopeSql } from '../access/scope.js';
import { todayIso } from '../../utils/time.js';

/**
 * Role dashboards for the management console. Every number is computed over
 * the caller's scope only:
 *   admin           whole institution
 *   warden          their hostels / blocks (student welfare focus)
 *   estate_manager  their departments (maintenance performance focus)
 *   supervisor      complaints assigned to them + their team's workload
 */
async function scoped(scope, sql, extra = []) {
  const params = [...extra];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const scopeSql = complaintScopeSql(scope, add);
  const { rows } = await pool.query(
    `WITH scoped AS (
       SELECT c.*, h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, b.id AS block_id, b.name AS block_name,
              r.room_number, (c.status = ANY('{${OPEN_STATUSES.join(',')}}'::text[])) AS is_open
         FROM complaints c
         JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
        WHERE c.deleted_at IS NULL ${scopeSql ? `AND ${scopeSql}` : ''}
     ) ${sql}`,
    params,
  );
  return rows;
}

const toMap = (rows, key, keys) => Object.fromEntries(keys.map((k) => [k, rows.find((row) => row[key] === k)?.total ?? 0]));

/** Open (pending) and resolved complaints in a console user's scope, for the warden's combined dashboard. */
export async function complaintCounts(scope) {
  const [row] = await scoped(scope, `SELECT count(*) FILTER (WHERE is_open) AS pending,
    count(*) FILTER (WHERE status = ANY('{${DONE_STATUSES.join(',')}}'::text[])) AS resolved FROM scoped`);
  return { pending: Number(row.pending), resolved: Number(row.resolved) };
}

export async function getManageDashboard(user, scope) {
  const tz = env.APP_TIMEZONE;
  const [cards, statusRows, priorityRows, categories, departments, hostels, monthly, urgent, slowest] = await Promise.all([
    scoped(
      scope,
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE is_open) AS open,
              count(*) FILTER (WHERE status IN ('submitted', 'reopened')) AS awaiting_review,
              count(*) FILTER (WHERE status IN ('submitted', 'reviewed', 'reopened')) AS unassigned,
              count(*) FILTER (WHERE status IN ('assigned', 'accepted')) AS assigned,
              count(*) FILTER (WHERE status = 'in_progress') AS in_progress,
              count(*) FILTER (WHERE status = 'admin_review') AS awaiting_verification,
              count(*) FILTER (WHERE status = 'resolved') AS awaiting_confirmation,
              count(*) FILTER (WHERE status = ANY('{${DONE_STATUSES.join(',')}}'::text[])) AS resolved,
              count(*) FILTER (WHERE is_open AND due_at < now()) AS overdue,
              count(*) FILTER (WHERE is_open AND escalation_level > 0) AS escalated,
              count(*) FILTER (WHERE reopen_count > 0) AS reopened,
              count(*) FILTER (WHERE is_open AND priority = 'emergency') AS emergency,
              count(*) FILTER (WHERE is_open AND priority = 'high') AS high_priority,
              count(*) FILTER (WHERE is_open AND NOT EXISTS (SELECT 1 FROM users su WHERE su.id = supervisor_id AND su.is_active)) AS no_supervisor,
              count(*) FILTER (WHERE (created_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date) AS today,
              round(avg(extract(epoch FROM (resolved_at - created_at)) / 3600) FILTER (WHERE resolved_at IS NOT NULL)::numeric, 1)::float AS avg_resolution_hours
         FROM scoped`,
      [tz],
    ),
    scoped(scope, 'SELECT status, count(*) AS total FROM scoped GROUP BY status'),
    scoped(scope, 'SELECT priority, count(*) AS total FROM scoped WHERE is_open GROUP BY priority'),
    scoped(
      scope,
      `SELECT cc.id, cc.name, count(*) AS total, count(*) FILTER (WHERE is_open) AS open
         FROM scoped s JOIN complaint_categories cc ON cc.id = s.category_id GROUP BY cc.id, cc.name ORDER BY total DESC LIMIT 12`,
    ),
    scoped(
      scope,
      `SELECT d.id, d.name, d.kind, count(*) AS total, count(*) FILTER (WHERE is_open) AS open,
              count(*) FILTER (WHERE is_open AND s.due_at < now()) AS overdue,
              round(avg(extract(epoch FROM (s.resolved_at - s.created_at)) / 3600) FILTER (WHERE s.resolved_at IS NOT NULL)::numeric, 1)::float AS avg_hours
         FROM scoped s JOIN departments d ON d.id = s.department_id GROUP BY d.id, d.name, d.kind ORDER BY total DESC`,
    ),
    scoped(
      scope,
      `SELECT hostel_id AS id, hostel_name AS name, hostel_code AS code, count(*) AS total, count(*) FILTER (WHERE is_open) AS open
         FROM scoped GROUP BY hostel_id, hostel_name, hostel_code ORDER BY total DESC`,
    ),
    scoped(
      scope,
      `, months AS (
         SELECT generate_series(date_trunc('month', now() AT TIME ZONE $1) - interval '5 months', date_trunc('month', now() AT TIME ZONE $1), interval '1 month') AS month
       )
       SELECT to_char(m.month, 'YYYY-MM') AS month,
              (SELECT count(*) FROM scoped s WHERE date_trunc('month', s.created_at AT TIME ZONE $1) = m.month) AS submitted,
              (SELECT count(*) FROM scoped s WHERE date_trunc('month', s.resolved_at AT TIME ZONE $1) = m.month) AS resolved,
              (SELECT count(*) FROM complaint_reopens cr JOIN scoped s ON s.id = cr.complaint_id
                WHERE date_trunc('month', cr.reopened_at AT TIME ZONE $1) = m.month) AS reopened
         FROM months m ORDER BY m.month`,
      [tz],
    ),
    scoped(
      scope,
      `SELECT s.id, s.ticket_id, s.problem_title, s.custom_problem, s.priority, s.status, s.created_at, s.due_at, s.escalation_level,
              (s.due_at < now()) AS is_overdue, s.hostel_code, s.block_name, s.room_number
         FROM scoped s
        WHERE is_open AND (s.priority IN ('emergency', 'high') OR s.due_at < now() OR s.escalation_level > 0)
        ORDER BY CASE s.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, s.escalation_level DESC, s.created_at
        LIMIT 8`,
    ),
    scoped(
      scope,
      `SELECT s.id, s.ticket_id, s.problem_title, s.custom_problem, s.status, s.created_at, s.hostel_code, s.block_name, s.room_number
         FROM scoped s WHERE is_open ORDER BY s.created_at LIMIT 5`,
    ),
  ]);

  const c = cards[0];
  const listRow = (row) => ({
    id: row.id,
    ticketId: row.ticket_id,
    title: row.custom_problem || row.problem_title,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    dueAt: row.due_at,
    isOverdue: row.is_overdue ?? false,
    escalationLevel: row.escalation_level ?? 0,
    location: `${row.hostel_code} · ${row.block_name} · Room ${row.room_number}`,
  });

  const result = {
    role: user.role,
    roleLabel: ROLE_LABELS[user.role],
    scope: await describeScope(user, scope),
    today: todayIso(),
    cards: {
      total: c.total,
      open: c.open,
      today: c.today,
      awaitingReview: c.awaiting_review,
      unassigned: c.unassigned,
      assigned: c.assigned,
      inProgress: c.in_progress,
      awaitingVerification: c.awaiting_verification,
      awaitingConfirmation: c.awaiting_confirmation,
      resolved: c.resolved,
      overdue: c.overdue,
      escalated: c.escalated,
      reopened: c.reopened,
      emergency: c.emergency,
      highPriority: c.high_priority,
      noSupervisor: c.no_supervisor,
      avgResolutionHours: c.avg_resolution_hours,
    },
    charts: {
      byStatus: toMap(statusRows, 'status', COMPLAINT_STATUSES),
      byPriority: toMap(priorityRows, 'priority', PRIORITIES),
      byCategory: categories.map((row) => ({ id: row.id, name: row.name, total: row.total, open: row.open })),
      byDepartment: departments.map((row) => ({ id: row.id, name: row.name, kind: row.kind, total: row.total, open: row.open, overdue: row.overdue, avgHours: row.avg_hours })),
      byHostel: hostels.map((row) => ({ id: row.id, name: row.name, code: row.code, total: row.total, open: row.open })),
      monthly: monthly.map((row) => ({ month: row.month, submitted: row.submitted, resolved: row.resolved, reopened: row.reopened })),
    },
    urgent: urgent.map(listRow),
    oldestOpen: slowest.map(listRow),
  };

  if (user.role === ROLES.SUPERVISOR || user.role === ROLES.ESTATE_MANAGER || user.role === ROLES.ADMIN) {
    result.teamWorkload = await teamWorkload(scope);
  }
  if (user.role === ROLES.ADMIN) {
    const { rows } = await pool.query(
      `SELECT (SELECT count(*) FROM notification_deliveries WHERE channel = 'email' AND status = 'failed') AS failed_emails,
              (SELECT count(*) FROM student_deactivation_requests WHERE status = 'pending') AS pending_deactivations,
              (SELECT count(*) FROM students s WHERE s.account_status = 'active' AND s.expected_graduation_date <= (now() AT TIME ZONE $1)::date) AS graduation_due`,
      [tz],
    );
    result.attention = {
      failedEmails: rows[0].failed_emails,
      pendingDeactivations: rows[0].pending_deactivations,
      graduationDue: rows[0].graduation_due,
    };
  }
  return result;
}

/** Open work per staff member (supervisors: their departments' staff). */
async function teamWorkload(scope) {
  const departmentIds = scope.all ? null : scope.departmentIds;
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, ms.staff_code, ms.availability, d.name AS department_name,
            count(a.id) FILTER (WHERE c.status IN ('assigned', 'accepted')) AS waiting,
            count(a.id) FILTER (WHERE c.status = 'in_progress') AS in_progress,
            count(a.id) FILTER (WHERE c.status = 'admin_review') AS awaiting_review
       FROM maintenance_staff ms
       JOIN users u ON u.id = ms.user_id
       LEFT JOIN departments d ON d.id = ms.department_id
       LEFT JOIN complaint_assignments a ON a.staff_id = u.id AND a.ended_at IS NULL
       LEFT JOIN complaints c ON c.id = a.complaint_id AND c.deleted_at IS NULL
      WHERE u.is_active AND u.deleted_at IS NULL AND ($1::int[] IS NULL OR ms.department_id = ANY($1::int[]))
      GROUP BY u.id, u.full_name, ms.staff_code, ms.availability, d.name
      ORDER BY (count(a.id) FILTER (WHERE c.status IN ('assigned', 'accepted', 'in_progress'))) DESC, u.full_name
      LIMIT 25`,
    [departmentIds],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.full_name,
    staffCode: row.staff_code,
    availability: row.availability,
    department: row.department_name,
    waiting: row.waiting,
    inProgress: row.in_progress,
    awaitingReview: row.awaiting_review,
  }));
}

async function describeScope(user, scope) {
  if (scope.all) return { label: 'All hostels and departments', hostels: [], departments: [] };
  const [hostels, departments] = await Promise.all([
    pool.query(
      `SELECT h.id, h.name, h.code, b.id AS block_id, b.name AS block_name
         FROM management_hostel_scopes s JOIN hostels h ON h.id = s.hostel_id LEFT JOIN blocks b ON b.id = s.block_id
        WHERE s.user_id = $1 ORDER BY h.name, b.name`,
      [user.id],
    ),
    pool.query(
      `SELECT d.id, d.name FROM management_department_scopes s JOIN departments d ON d.id = s.department_id WHERE s.user_id = $1 ORDER BY d.name`,
      [user.id],
    ),
  ]);
  const hostelList = hostels.rows.map((row) => ({ id: row.id, name: row.name, code: row.code, block: row.block_id ? { id: row.block_id, name: row.block_name } : null }));
  const departmentList = departments.rows;
  let label;
  if (user.role === ROLES.SUPERVISOR) label = departmentList.length ? `Supervising ${departmentList.map((d) => d.name).join(', ')}` : 'Complaints assigned to you';
  else if (user.role === ROLES.WARDEN) label = hostelList.length ? hostelList.map((h) => (h.block ? `${h.code} · ${h.block.name}` : h.name)).join(', ') : 'No hostel assigned yet';
  else label = departmentList.length ? departmentList.map((d) => d.name).join(', ') : 'All departments';
  return { label, hostels: hostelList, departments: departmentList };
}
