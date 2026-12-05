import { pool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { OPEN_STATUSES, TERMINAL_STATUSES } from '../../constants/complaints.js';
import { previousPeriod } from '../../utils/time.js';
import { listMonitoring } from '../complaint-limits/complaintLimits.service.js';

/**
 * Monthly (or any date-range) complaint report, computed from PostgreSQL only.
 *
 * Calculation rules (also documented in docs/REPORTS.md):
 *  - The period is [start 00:00, end 24:00) in the institution timezone (APP_TIMEZONE).
 *  - "New complaints" = unique complaint tokens created in the period. A reopened
 *    complaint keeps its token and is NEVER counted as new again.
 *  - Reopen events are counted separately (complaint_reopens rows in the period),
 *    together with the number of distinct complaints reopened.
 *  - Activity (resolved / verified / closed) uses event timestamps from the
 *    append-only status history, so a complaint resolved twice in a month counts
 *    as two resolution events but one resolved complaint.
 *  - "Carried over" = complaints created before the period that were still open
 *    when it started (status as of the start, from history).
 *  - Status at the end of the period is reconstructed from history, so a report
 *    for a past month does not change when complaints move later.
 *  - Resolution rate = complaints resolved in the period ÷ (carried over + new), %.
 *  - Average resolution time = mean of (resolution event − complaint created) for
 *    resolution events in the period, in hours.
 *  - Empty periods return zeros / empty lists, never errors.
 */
const list = (values) => `'{${values.join(',')}}'::text[]`;

export async function computeReport({ periodStart, periodEnd, hostelId = null }, { withComparison = true } = {}) {
  const tz = env.APP_TIMEZONE;
  // $1 tz, $2 start date, $3 end date, $4 hostel
  const base = [tz, periodStart, periodEnd, hostelId];
  const q = async (sql, extra = []) => (await pool.query(sql, [...base, ...extra])).rows;
  const RANGE = `
    bounds AS (
      SELECT ($2::date)::timestamp AT TIME ZONE $1 AS t0, (($3::date) + 1)::timestamp AT TIME ZONE $1 AS t1
    ),
    cx AS (
      SELECT c.*, h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, b.id AS block_id, b.name AS block_name,
             d.name AS department_name, d.kind AS department_kind
        FROM complaints c
        JOIN rooms r ON r.id = c.room_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
        LEFT JOIN departments d ON d.id = c.department_id
       WHERE c.deleted_at IS NULL AND ($4::int IS NULL OR h.id = $4::int)
    )`;
  const statusAt = (bound) => `
    SELECT DISTINCT ON (sh.complaint_id) sh.complaint_id, sh.to_status
      FROM complaint_status_history sh JOIN cx ON cx.id = sh.complaint_id, bounds
     WHERE sh.created_at < bounds.${bound}
     ORDER BY sh.complaint_id, sh.created_at DESC, sh.id DESC`;

  const [totals, endStatus, byHostel, byBlock, byCategory, byDepartment, staff, supervisors, food, laundry, feedback, trend] =
    await Promise.all([
      q(`WITH ${RANGE},
           start_status AS (${statusAt('t0')}),
           events AS (
             SELECT sh.complaint_id, sh.to_status, sh.created_at FROM complaint_status_history sh
               JOIN cx ON cx.id = sh.complaint_id, bounds
              WHERE sh.created_at >= bounds.t0 AND sh.created_at < bounds.t1 AND sh.from_status IS DISTINCT FROM sh.to_status
           )
         SELECT
           (SELECT count(*) FROM cx, bounds WHERE cx.created_at >= t0 AND cx.created_at < t1) AS new_complaints,
           (SELECT count(*) FROM cx, bounds WHERE cx.created_at >= t0 AND cx.created_at < t1 AND cx.priority = 'emergency') AS new_emergency,
           (SELECT count(*) FROM cx JOIN start_status ss ON ss.complaint_id = cx.id, bounds
             WHERE cx.created_at < t0 AND NOT (ss.to_status::text = ANY(${list(TERMINAL_STATUSES)}))) AS carried_over,
           (SELECT count(*) FROM events WHERE to_status = 'resolved') AS resolution_events,
           (SELECT count(DISTINCT complaint_id) FROM events WHERE to_status = 'resolved') AS resolved,
           (SELECT count(DISTINCT complaint_id) FROM events WHERE to_status = 'verified') AS verified,
           (SELECT count(DISTINCT complaint_id) FROM events WHERE to_status = 'closed') AS closed,
           (SELECT count(DISTINCT complaint_id) FROM events WHERE to_status IN ('rejected', 'cancelled')) AS rejected_cancelled,
           (SELECT count(*) FROM complaint_reopens cr JOIN cx ON cx.id = cr.complaint_id, bounds
             WHERE cr.reopened_at >= t0 AND cr.reopened_at < t1) AS reopen_events,
           (SELECT count(DISTINCT cr.complaint_id) FROM complaint_reopens cr JOIN cx ON cx.id = cr.complaint_id, bounds
             WHERE cr.reopened_at >= t0 AND cr.reopened_at < t1) AS reopened_complaints,
           (SELECT round(avg(extract(epoch FROM (e.created_at - cx.created_at)) / 3600)::numeric, 1)::float
              FROM events e JOIN cx ON cx.id = e.complaint_id WHERE e.to_status = 'resolved') AS avg_resolution_hours,
           (SELECT count(*) FROM cx, bounds WHERE cx.escalated_at >= t0 AND cx.escalated_at < t1) AS escalated`),
      q(`WITH ${RANGE}, end_status AS (${statusAt('t1')})
         SELECT es.to_status::text AS status, count(*) AS total,
                count(*) FILTER (WHERE cx.due_at < (SELECT t1 FROM bounds)
                                   AND es.to_status::text = ANY(${list(OPEN_STATUSES)})) AS overdue
           FROM end_status es JOIN cx ON cx.id = es.complaint_id GROUP BY es.to_status`),
      grouped(q, RANGE, 'cx.hostel_id', 'cx.hostel_name'),
      grouped(q, RANGE, 'cx.block_id', `cx.hostel_code || ' · ' || cx.block_name`),
      grouped(q, RANGE, 'cx.category_id', 'cx.category_name'),
      grouped(q, RANGE, 'cx.department_id', `COALESCE(cx.department_name, 'Unassigned')`),
      q(`WITH ${RANGE}
         SELECT u.id, u.full_name, ms.staff_code, d.name AS department_name,
                count(*) FILTER (WHERE a.assigned_at >= t0 AND a.assigned_at < t1) AS assigned,
                count(*) FILTER (WHERE a.completed_at >= t0 AND a.completed_at < t1) AS completed,
                round(avg(extract(epoch FROM (a.completed_at - a.assigned_at)) / 3600)
                  FILTER (WHERE a.completed_at >= t0 AND a.completed_at < t1)::numeric, 1)::float AS avg_completion_hours,
                (SELECT round(avg(f.rating)::numeric, 2)::float FROM feedback f WHERE f.staff_id = u.id AND f.created_at >= t0 AND f.created_at < t1) AS avg_rating,
                (SELECT count(*) FROM complaint_status_history sh JOIN complaint_assignments a2 ON a2.complaint_id = sh.complaint_id AND a2.staff_id = u.id
                  WHERE sh.event = 'rework_requested' AND sh.created_at >= t0 AND sh.created_at < t1
                    AND sh.created_at BETWEEN a2.assigned_at AND COALESCE(a2.ended_at, 'infinity')) AS rework
           FROM complaint_assignments a
           JOIN cx ON cx.id = a.complaint_id
           JOIN users u ON u.id = a.staff_id
           JOIN maintenance_staff ms ON ms.user_id = u.id
           LEFT JOIN departments d ON d.id = ms.department_id, bounds
          WHERE (a.assigned_at < t1 AND COALESCE(a.ended_at, a.completed_at, 'infinity') >= t0)
          GROUP BY u.id, u.full_name, ms.staff_code, d.name, t0, t1
          ORDER BY completed DESC, u.full_name`),
      q(`WITH ${RANGE}
         SELECT u.id, u.full_name,
                count(*) FILTER (WHERE sh.to_status = 'resolved' AND sh.from_status = 'admin_review') AS verified_work,
                count(*) FILTER (WHERE sh.event = 'rework_requested') AS rework_requested,
                count(*) FILTER (WHERE sh.to_status = 'assigned') AS assignments_made,
                count(*) FILTER (WHERE sh.to_status = 'closed') AS closed
           FROM complaint_status_history sh
           JOIN cx ON cx.id = sh.complaint_id
           JOIN users u ON u.id = sh.changed_by, bounds
          WHERE sh.actor_role = 'supervisor' AND sh.created_at >= t0 AND sh.created_at < t1
          GROUP BY u.id, u.full_name ORDER BY verified_work DESC, u.full_name`),
      q(`WITH ${RANGE}
         SELECT COALESCE(cx.state_classification_name, 'Not specified') AS name, count(*) AS total,
                count(*) FILTER (WHERE cx.resolved_at IS NOT NULL) AS resolved
           FROM cx, bounds
          WHERE cx.department_kind = 'food' AND cx.created_at >= t0 AND cx.created_at < t1
          GROUP BY 1 ORDER BY total DESC, name`),
      q(`WITH ${RANGE}
         SELECT COALESCE(cx.custom_problem, cx.problem_title) AS name, count(*) AS total,
                count(*) FILTER (WHERE cx.resolved_at IS NOT NULL) AS resolved
           FROM cx, bounds
          WHERE cx.department_kind = 'laundry' AND cx.created_at >= t0 AND cx.created_at < t1
          GROUP BY 1 ORDER BY total DESC, name`),
      q(`WITH ${RANGE}
         SELECT f.rating, count(*) AS total FROM feedback f JOIN cx ON cx.id = f.complaint_id, bounds
          WHERE f.created_at >= t0 AND f.created_at < t1 GROUP BY f.rating`),
      // Six-month trend ending with this period's month.
      q(`WITH ${RANGE},
           months AS (
             SELECT generate_series(date_trunc('month', $3::date) - interval '5 months', date_trunc('month', $3::date), interval '1 month')::date AS m
           )
         SELECT to_char(m, 'YYYY-MM') AS month,
                (SELECT count(*) FROM cx WHERE (cx.created_at AT TIME ZONE $1)::date >= m
                   AND (cx.created_at AT TIME ZONE $1)::date < (m + interval '1 month')::date) AS submitted,
                (SELECT count(DISTINCT sh.complaint_id) FROM complaint_status_history sh JOIN cx ON cx.id = sh.complaint_id
                  WHERE sh.to_status = 'resolved' AND sh.from_status IS DISTINCT FROM sh.to_status
                    AND (sh.created_at AT TIME ZONE $1)::date >= m AND (sh.created_at AT TIME ZONE $1)::date < (m + interval '1 month')::date) AS resolved,
                (SELECT count(*) FROM complaint_reopens cr JOIN cx ON cx.id = cr.complaint_id
                  WHERE (cr.reopened_at AT TIME ZONE $1)::date >= m AND (cr.reopened_at AT TIME ZONE $1)::date < (m + interval '1 month')::date) AS reopened,
                (SELECT round(avg(extract(epoch FROM (sh.created_at - cx.created_at)) / 3600)::numeric, 1)::float
                   FROM complaint_status_history sh JOIN cx ON cx.id = sh.complaint_id
                  WHERE sh.to_status = 'resolved' AND sh.from_status IS DISTINCT FROM sh.to_status
                    AND (sh.created_at AT TIME ZONE $1)::date >= m AND (sh.created_at AT TIME ZONE $1)::date < (m + interval '1 month')::date) AS avg_resolution_hours
           FROM months ORDER BY m`),
    ]);

  const t = totals[0];
  const statusAtEnd = Object.fromEntries(endStatus.map((row) => [row.status, row.total]));
  const sumStatus = (statuses) => statuses.reduce((total, status) => total + (statusAtEnd[status] ?? 0), 0);
  const workload = t.carried_over + t.new_complaints;
  const ratings = Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [rating, 0]));
  for (const row of feedback) ratings[row.rating] = row.total;
  const feedbackCount = Object.values(ratings).reduce((a, b) => a + b, 0);
  const ratingSum = Object.entries(ratings).reduce((sum, [rating, count]) => sum + Number(rating) * count, 0);

  const limits = await listMonitoring({ all: true }, { period: 'custom', from: periodStart, to: periodEnd, hostelId: hostelId ?? undefined, all: true });
  const exceeding = limits.items.filter((item) => item.status === 'exceeded' || item.status === 'at_limit');

  const summary = {
    newComplaints: t.new_complaints,
    newEmergency: t.new_emergency,
    carriedOver: t.carried_over,
    workload,
    resolved: t.resolved,
    resolutionEvents: t.resolution_events,
    verified: t.verified,
    closed: t.closed,
    rejectedCancelled: t.rejected_cancelled,
    reopenEvents: t.reopen_events,
    reopenedComplaints: t.reopened_complaints,
    escalated: t.escalated,
    pendingAtEnd: sumStatus(['submitted', 'reviewed', 'reopened']),
    assignedAtEnd: sumStatus(['assigned', 'accepted']),
    inProgressAtEnd: sumStatus(['in_progress']),
    awaitingVerificationAtEnd: sumStatus(['completed', 'admin_review']),
    openAtEnd: sumStatus(OPEN_STATUSES),
    overdueAtEnd: endStatus.reduce((total, row) => total + row.overdue, 0),
    resolutionRate: workload ? Math.round((t.resolved / workload) * 1000) / 10 : null,
    avgResolutionHours: t.avg_resolution_hours,
    feedbackCount,
    avgRating: feedbackCount ? Math.round((ratingSum / feedbackCount) * 100) / 100 : null,
    studentsOverLimit: exceeding.length,
  };

  const report = {
    period: { start: periodStart, end: periodEnd, timezone: tz, hostelId },
    generatedAt: new Date().toISOString(),
    summary,
    statusAtEnd,
    byHostel,
    byBlock,
    byCategory,
    byDepartment,
    staff: staff.map((row) => ({
      id: row.id,
      name: row.full_name,
      staffCode: row.staff_code,
      department: row.department_name,
      assigned: row.assigned,
      completed: row.completed,
      avgCompletionHours: row.avg_completion_hours,
      avgRating: row.avg_rating,
      rework: row.rework,
    })),
    supervisors: supervisors.map((row) => ({
      id: row.id,
      name: row.full_name,
      verifiedWork: row.verified_work,
      reworkRequested: row.rework_requested,
      assignmentsMade: row.assignments_made,
      closed: row.closed,
    })),
    food: food.map((row) => ({ name: row.name, total: row.total, resolved: row.resolved })),
    laundry: laundry.map((row) => ({ name: row.name, total: row.total, resolved: row.resolved })),
    complaintLimits: {
      limit: limits.settings.limit,
      students: exceeding.slice(0, 50).map((item) => ({
        id: item.student.id,
        name: item.student.fullName,
        registerNumber: item.student.registerNumber,
        hostel: item.location?.hostel.code ?? null,
        count: item.count,
        limit: item.limit,
        status: item.status,
      })),
    },
    feedback: { count: feedbackCount, avgRating: summary.avgRating, ratings },
    trend,
  };

  if (withComparison) {
    const prev = previousPeriod(periodStart, periodEnd);
    const previous = await computeReport({ periodStart: prev.start, periodEnd: prev.end, hostelId }, { withComparison: false });
    const keys = ['newComplaints', 'resolved', 'closed', 'reopenEvents', 'openAtEnd', 'overdueAtEnd', 'resolutionRate', 'avgResolutionHours', 'avgRating'];
    report.comparison = {
      previousPeriod: prev,
      metrics: Object.fromEntries(
        keys.map((key) => {
          const current = summary[key];
          const before = previous.summary[key];
          const change = current === null || before === null ? null : Math.round((current - before) * 10) / 10;
          const percent = before ? Math.round(((current - before) / before) * 1000) / 10 : null;
          return [key, { current, previous: before, change, percent }];
        }),
      ),
    };
  }
  return report;
}

/** New complaints in the period per dimension, with how many were resolved (by now) and still open at the end. */
function grouped(q, RANGE, key, label) {
  return q(`WITH ${RANGE}
    SELECT ${key} AS id, ${label} AS name, count(*) AS total,
           count(*) FILTER (WHERE cx.resolved_at IS NOT NULL AND cx.resolved_at < t1) AS resolved,
           count(*) FILTER (WHERE cx.reopen_count > 0) AS reopened,
           round(avg(extract(epoch FROM (cx.resolved_at - cx.created_at)) / 3600) FILTER (WHERE cx.resolved_at IS NOT NULL AND cx.resolved_at < t1)::numeric, 1)::float AS avg_resolution_hours
      FROM cx, bounds
     WHERE cx.created_at >= t0 AND cx.created_at < t1
     GROUP BY ${key}, ${label}
     ORDER BY total DESC, name
     LIMIT 50`);
}
