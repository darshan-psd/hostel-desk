import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { DONE_STATUSES, OPEN_STATUSES } from '../../constants/complaints.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { monthPeriod, zonedParts } from '../../utils/time.js';
import { studentScopeSql } from '../access/scope.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { listActiveAdminIds, listResponsibleManagers } from '../notifications/notifications.repository.js';
import { getComplaintLimitSettings } from '../settings/settings.service.js';

/**
 * Complaint Limit Monitoring.
 *
 * Identifies students whose complaint count in a period exceeds a configurable
 * limit. It is monitoring only: a high count often means a genuine
 * infrastructure problem, so nothing is ever blocked automatically. Management
 * reviews each case; an admin may restrict new non-emergency complaints only
 * when the institution has enabled that policy, with a documented reason, and
 * can lift it at any time.
 *
 * Counting rules (shown in the UI):
 *   - a complaint counts in the period it was submitted (institution timezone);
 *   - "includeClosed = false" leaves out complaints that were closed, rejected or cancelled;
 *   - reopening never creates a new complaint; with "countReopened" each reopen
 *     in the period adds one to the count;
 *   - duplicates (same problem, same room, same period) are reported separately.
 */

const PERIODS = ['daily', 'weekly', 'monthly'];
const EXCLUDED_WHEN_NOT_INCLUDING_CLOSED = ['closed', 'rejected', 'cancelled'];

const isoDate = (date) => date.toISOString().slice(0, 10);

/** { start, end } of the current daily / weekly (Mon–Sun) / monthly period in the institution timezone. */
export function currentPeriod(period, now = new Date()) {
  const { year, month, day } = zonedParts(now);
  if (period === 'monthly') return monthPeriod(year, month);
  const today = new Date(Date.UTC(year, month - 1, day));
  if (period === 'daily') return { start: isoDate(today), end: isoDate(today) };
  const weekday = (today.getUTCDay() + 6) % 7; // Monday = 0
  const start = new Date(today.getTime() - weekday * 86_400_000);
  return { start: isoDate(start), end: isoDate(new Date(start.getTime() + 6 * 86_400_000)) };
}

const limitKey = (period) => `${period}Limit`;

/** The limit for a student's hostel/block: block rule → hostel rule → global. */
export function effectiveLimit(settings, period, { hostelId, blockId }) {
  const key = limitKey(period);
  const block = settings.blockRules?.find((rule) => rule.blockId === blockId && rule[key]);
  if (block) return { value: block[key], source: 'block' };
  const hostel = settings.hostelRules?.find((rule) => rule.hostelId === hostelId && rule[key]);
  if (hostel) return { value: hostel[key], source: 'hostel' };
  return settings[key] ? { value: settings[key], source: 'global' } : null;
}

export function classify(count, limit) {
  if (!limit) return 'normal';
  if (count > limit) return 'exceeded';
  if (count === limit) return 'at_limit';
  if (limit >= 3 && count >= Math.ceil(limit * 0.8)) return 'near_limit';
  return 'normal';
}

function countSql(settings, alias = 'c') {
  return settings.includeClosed
    ? 'TRUE'
    : `${alias}.status NOT IN (${EXCLUDED_WHEN_NOT_INCLUDING_CLOSED.map((s) => `'${s}'`).join(', ')})`;
}

/**
 * After a complaint is submitted (same transaction): if the student is now over
 * a configured limit, alert admins and the hostel's wardens once per period.
 * Never blocks the complaint.
 */
export async function checkLimitAfterSubmission(db, studentId, context) {
  const settings = await getComplaintLimitSettings();
  if (!settings.monitoringEnabled) return null;
  let worst = null;
  for (const period of PERIODS) {
    const limit = effectiveLimit(settings, period, context);
    if (!limit) continue;
    const range = currentPeriod(period);
    const { rows } = await db.query(
      `SELECT count(*) AS total FROM complaints c
        WHERE c.student_id = $1 AND c.deleted_at IS NULL AND ${countSql(settings)}
          AND (c.created_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date`,
      [studentId, range.start, range.end, env.APP_TIMEZONE],
    );
    let count = rows[0].total;
    if (settings.countReopened) {
      const reopens = await db.query(
        `SELECT count(*) AS total FROM complaint_reopens r JOIN complaints c ON c.id = r.complaint_id
          WHERE c.student_id = $1 AND (r.reopened_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date`,
        [studentId, range.start, range.end, env.APP_TIMEZONE],
      );
      count += reopens.rows[0].total;
    }
    if (count > limit.value) {
      worst = { period, count, limit: limit.value, range };
      const recipients = [
        ...(await listActiveAdminIds(db)).map((id) => ({ userId: id, role: ROLES.ADMIN })),
        ...(await listResponsibleManagers({ hostelId: context.hostelId, blockId: context.blockId, roles: [ROLES.WARDEN] }, db)).map(
          (row) => ({ userId: row.id, role: row.role }),
        ),
      ];
      await notifyUsers(db, recipients, {
        type: 'student.complaint_limit_exceeded',
        title: `Complaint limit exceeded: ${context.studentName}`,
        message: `${context.studentName} (${context.registerNumber}, ${context.location}) has ${count} complaints this ${period.replace('ly', '')} — above the configured limit of ${limit.value}. Review it under Complaint Limit Monitoring. Nothing has been blocked.`,
        link: '/admin/complaint-limits',
        data: { studentId, period, count, limit: limit.value },
        dedupeKey: `limit:${studentId}:${period}:${range.start}`,
      });
    }
  }
  return worst;
}

function resolveRange(query, settings) {
  const period = query.period ?? settings.period ?? 'monthly';
  if (period === 'custom') {
    if (!query.from || !query.to) {
      throw ApiError.validation('Choose a date range.', { from: 'Choose the start and end dates for a custom period' });
    }
    if (query.from > query.to) throw ApiError.validation('The start date must be before the end date.', { from: 'Start must be before end' });
    return { period, start: query.from, end: query.to };
  }
  return { period, ...currentPeriod(period) };
}

/** For a custom period the monthly limit is used. */
const limitPeriodFor = (period) => (PERIODS.includes(period) ? period : 'monthly');

/**
 * Students with complaint activity in the period, with their counts and status
 * against the configured limit. Wardens only see students in their hostels.
 */
export async function listMonitoring(scope, query) {
  const settings = await getComplaintLimitSettings();
  const range = resolveRange(query, settings);
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const tz = add(env.APP_TIMEZONE);
  const start = add(range.start);
  const end = add(range.end);
  const inPeriod = `(c.created_at AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date`;
  const where = ['u.deleted_at IS NULL'];
  const scopeSql = studentScopeSql(scope, add);
  if (scopeSql) where.push(scopeSql);
  if (query.hostelId) where.push(`h.id = ${add(query.hostelId)}`);
  if (query.blockId) where.push(`b.id = ${add(query.blockId)}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(u.full_name ILIKE ${p} OR s.register_number ILIKE ${p})`);
  }
  const categoryFilter = query.categoryId ? `AND c.category_id = ${add(query.categoryId)}` : '';
  const counted = countSql(settings);

  const { rows } = await pool.query(
    `SELECT s.user_id AS student_id, u.full_name, s.register_number, s.account_status, s.complaint_restricted,
            h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code, b.id AS block_id, b.name AS block_name, r.room_number,
            count(c.id) FILTER (WHERE ${counted}) AS counted,
            count(c.id) AS total,
            count(c.id) FILTER (WHERE c.status = ANY(${add(OPEN_STATUSES)}::text[])) AS open,
            count(c.id) FILTER (WHERE c.status = ANY(${add(DONE_STATUSES)}::text[])) AS resolved,
            count(c.id) FILTER (WHERE c.reopen_count > 0) AS reopened,
            count(c.id) - count(DISTINCT (c.problem_id, c.room_id)) AS duplicates,
            (SELECT count(*) FROM complaint_reopens cr JOIN complaints c2 ON c2.id = cr.complaint_id
              WHERE c2.student_id = s.user_id AND (cr.reopened_at AT TIME ZONE ${tz})::date BETWEEN ${start}::date AND ${end}::date) AS reopen_events,
            max(c.created_at) AS latest_complaint_at,
            lr.status AS review_status, lr.notes AS review_notes, lr.created_at AS reviewed_at, ru.full_name AS reviewed_by
       FROM students s
       JOIN users u ON u.id = s.user_id
       JOIN complaints c ON c.student_id = s.user_id AND c.deleted_at IS NULL AND ${inPeriod} ${categoryFilter}
       LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN blocks b ON b.id = r.block_id
       LEFT JOIN hostels h ON h.id = b.hostel_id
       LEFT JOIN complaint_limit_reviews lr ON lr.student_id = s.user_id AND lr.period_start = ${start}::date AND lr.period_end = ${end}::date
       LEFT JOIN users ru ON ru.id = lr.reviewed_by
      WHERE ${where.join(' AND ')}
      GROUP BY s.user_id, u.full_name, s.register_number, s.account_status, s.complaint_restricted,
               h.id, h.name, h.code, b.id, b.name, r.room_number, lr.status, lr.notes, lr.created_at, ru.full_name`,
    params,
  );

  const limitPeriod = limitPeriodFor(range.period);
  const all = rows.map((row) => {
    const limit = effectiveLimit(settings, limitPeriod, { hostelId: row.hostel_id, blockId: row.block_id });
    const count = row.counted + (settings.countReopened ? row.reopen_events : 0);
    const status = classify(count, limit?.value);
    return {
      student: { id: row.student_id, fullName: row.full_name, registerNumber: row.register_number, accountStatus: row.account_status, complaintRestricted: row.complaint_restricted },
      location: row.hostel_id
        ? { hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code }, block: { id: row.block_id, name: row.block_name }, roomNumber: row.room_number }
        : null,
      count,
      totalComplaints: row.total,
      openComplaints: row.open,
      resolvedComplaints: row.resolved,
      reopenedComplaints: row.reopened,
      reopenEvents: row.reopen_events,
      duplicateComplaints: row.duplicates,
      limit: limit?.value ?? null,
      limitSource: limit?.source ?? null,
      excess: limit ? Math.max(0, count - limit.value) : 0,
      status,
      latestComplaintAt: row.latest_complaint_at,
      review: row.review_status
        ? { status: row.review_status, notes: row.review_notes, reviewedAt: row.reviewed_at, reviewedBy: row.reviewed_by }
        : null,
    };
  });

  const summary = { students: all.length, normal: 0, nearLimit: 0, atLimit: 0, exceeded: 0, reviewed: 0 };
  for (const item of all) {
    if (item.status === 'exceeded') summary.exceeded += 1;
    else if (item.status === 'at_limit') summary.atLimit += 1;
    else if (item.status === 'near_limit') summary.nearLimit += 1;
    else summary.normal += 1;
    if (item.review) summary.reviewed += 1;
  }

  const filtered = query.status && query.status !== 'all' ? all.filter((item) => item.status === query.status) : all;
  const sorters = {
    count_desc: (a, b) => b.count - a.count || a.student.fullName.localeCompare(b.student.fullName),
    count_asc: (a, b) => a.count - b.count || a.student.fullName.localeCompare(b.student.fullName),
    excess: (a, b) => b.excess - a.excess || b.count - a.count,
    latest: (a, b) => new Date(b.latestComplaintAt) - new Date(a.latestComplaintAt),
    name: (a, b) => a.student.fullName.localeCompare(b.student.fullName),
  };
  filtered.sort(sorters[query.sort] ?? sorters.count_desc);
  const page = pagination(query, 25);
  return {
    period: { type: range.period, start: range.start, end: range.end, limitPeriod },
    settings: {
      monitoringEnabled: settings.monitoringEnabled,
      enforcementEnabled: settings.enforcementEnabled,
      includeClosed: settings.includeClosed,
      countReopened: settings.countReopened,
      limit: settings[limitKey(limitPeriod)] ?? null,
    },
    summary,
    // `all` is used by the CSV export, which must not be cut off at a page.
    items: query.all ? filtered : filtered.slice(page.offset, page.offset + page.pageSize),
    meta: pageMeta(page, filtered.length),
  };
}

async function requireStudentInScope(scope, studentId, db = pool) {
  const params = [studentId];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };
  const scopeSql = studentScopeSql(scope, add);
  const { rows } = await db.query(
    `SELECT s.user_id, u.full_name, s.register_number, s.complaint_restricted, s.complaint_restriction_reason
       FROM students s JOIN users u ON u.id = s.user_id
       LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
       LEFT JOIN rooms r ON r.id = ra.room_id
       LEFT JOIN blocks b ON b.id = r.block_id
       LEFT JOIN hostels h ON h.id = b.hostel_id
      WHERE s.user_id = $1 AND u.deleted_at IS NULL ${scopeSql ? `AND ${scopeSql}` : ''}
      ${db === pool ? '' : 'FOR UPDATE OF s'}`,
    params,
  );
  if (!rows[0]) throw ApiError.notFound('Student not found.', 'STUDENT_NOT_FOUND');
  return rows[0];
}

/** Record a management review of a student's complaint activity for a period. */
export async function reviewStudent(actor, scope, studentId, input) {
  return withTransaction(async (db) => {
    const student = await requireStudentInScope(scope, studentId, db);
    if (input.status === 'restricted') {
      throw ApiError.validation('Use "Restrict complaints" to restrict a student.', { status: 'Choose a review outcome' });
    }
    await db.query(
      `INSERT INTO complaint_limit_reviews
         (student_id, period_start, period_end, complaint_count, limit_value, status, notes, reviewed_by, reviewed_role)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (student_id, period_start, period_end)
       DO UPDATE SET status = EXCLUDED.status, notes = EXCLUDED.notes, complaint_count = EXCLUDED.complaint_count,
                     limit_value = EXCLUDED.limit_value, reviewed_by = EXCLUDED.reviewed_by, reviewed_role = EXCLUDED.reviewed_role`,
      [studentId, input.periodStart, input.periodEnd, input.count, input.limit, input.status, input.notes, actor.id, actor.role],
    );
    await recordAdminAction(db, actor, {
      action: 'complaint_limit.reviewed',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${student.full_name} (${student.register_number})`,
      next: { period: `${input.periodStart}…${input.periodEnd}`, status: input.status, count: input.count, limit: input.limit, notes: input.notes },
    });
    return { studentId, status: input.status };
  });
}

/** Admin-approved restriction of new non-emergency complaints. */
export async function restrictStudent(actor, studentId, { reason }) {
  const settings = await getComplaintLimitSettings();
  if (!settings.enforcementEnabled) {
    throw ApiError.conflict(
      'Complaint restrictions are turned off. An admin must first enable the approved restriction policy in Complaint Limit settings.',
      'ENFORCEMENT_DISABLED',
    );
  }
  return withTransaction(async (db) => {
    const student = await requireStudentInScope({ all: true }, studentId, db);
    if (student.complaint_restricted) throw ApiError.conflict('This student is already restricted.', 'ALREADY_RESTRICTED');
    await db.query(
      `UPDATE students SET complaint_restricted = TRUE, complaint_restriction_reason = $2, complaint_restricted_by = $3,
              complaint_restricted_at = now() WHERE user_id = $1`,
      [studentId, reason, actor.id],
    );
    await db.query(
      `INSERT INTO student_account_history (student_id, action, reason, performed_by, performed_by_role)
       VALUES ($1, 'complaint_restricted', $2, $3, $4)`,
      [studentId, reason, actor.id, actor.role],
    );
    await recordAdminAction(db, actor, {
      action: 'student.complaints_restricted',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${student.full_name} (${student.register_number})`,
      previous: { complaintRestricted: false },
      next: { complaintRestricted: true, reason },
    });
    await notifyUsers(db, [{ userId: studentId, role: ROLES.STUDENT }], {
      type: 'student.complaints_restricted',
      title: 'New complaints restricted',
      message: `The hostel office has temporarily restricted new non-emergency complaints from your account. Reason: ${reason}. Emergencies can still be reported, or contact the hostel office.`,
      link: '/student',
    });
    return { studentId, complaintRestricted: true };
  });
}

export async function removeRestriction(actor, studentId, { reason }) {
  return withTransaction(async (db) => {
    const student = await requireStudentInScope({ all: true }, studentId, db);
    if (!student.complaint_restricted) throw ApiError.conflict('This student is not restricted.', 'NOT_RESTRICTED');
    await db.query(
      `UPDATE students SET complaint_restricted = FALSE, complaint_restriction_reason = NULL, complaint_restricted_by = NULL,
              complaint_restricted_at = NULL WHERE user_id = $1`,
      [studentId],
    );
    await db.query(
      `INSERT INTO student_account_history (student_id, action, reason, performed_by, performed_by_role)
       VALUES ($1, 'restriction_removed', $2, $3, $4)`,
      [studentId, reason, actor.id, actor.role],
    );
    await recordAdminAction(db, actor, {
      action: 'student.complaints_unrestricted',
      entityType: 'student',
      entityId: studentId,
      entityLabel: `${student.full_name} (${student.register_number})`,
      previous: { complaintRestricted: true, reason: student.complaint_restriction_reason },
      next: { complaintRestricted: false, reason },
    });
    await notifyUsers(db, [{ userId: studentId, role: ROLES.STUDENT }], {
      type: 'student.complaints_unrestricted',
      title: 'Complaint restriction removed',
      message: 'You can submit complaints normally again.',
      link: '/student',
    });
    return { studentId, complaintRestricted: false };
  });
}
