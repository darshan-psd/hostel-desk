import { pool } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { loadScope, studentScopeSql } from '../access/scope.js';
import { LEVELS, PENDING_STATUSES, REJECTED_STATUSES, WARDEN_TYPE, levelForRole } from './outpass.constants.js';

/**
 * Who may see which outpasses. Every list, detail, count, chart and export is
 * built on `baseQuery`, so a figure can never include a record its viewer
 * could not open. A record outside it answers 404.
 *
 *   student           their own
 *   mentor/hod/dean   applications that reached their stage and are assigned to them
 *   warden            applications that reached their (final) stage and are assigned to
 *                     them, plus every finally approved outpass of their hostels / blocks
 *   admin             everything except drafts
 */
export async function loadViewer(user) {
  return { id: user.id, role: user.role, scope: user.role === ROLES.WARDEN ? await loadScope(user) : null };
}

const list = (values) => values.map((value) => `'${value}'`).join(', ');

/** @returns {{ from: string, where: string[] }} `o` = request, `t` = type, `mine` = the viewer's own approval row */
export function baseQuery(viewer, add) {
  let from = 'outpass_requests o JOIN outpass_types t ON t.id = o.outpass_type_id';
  const where = [];
  const level = levelForRole(viewer.role);
  if (viewer.role === ROLES.WARDEN) {
    from += ` LEFT JOIN outpass_approvals mine ON mine.outpass_id = o.id AND mine.approval_level = ${level.level}
                   AND mine.approver_id = ${add(viewer.id)} AND mine.received_at IS NOT NULL`;
    const scope = studentScopeSql(viewer.scope, add, { hostel: 'o.hostel_id', block: 'o.block_id' }) ?? 'FALSE';
    where.push(`(mine.id IS NOT NULL OR (o.final_approved_at IS NOT NULL AND ${scope}))`);
  } else if (level) {
    from += ` JOIN outpass_approvals mine ON mine.outpass_id = o.id AND mine.approval_level = ${level.level}
                   AND mine.approver_id = ${add(viewer.id)} AND mine.received_at IS NOT NULL`;
  } else if (viewer.role === ROLES.STUDENT) where.push(`o.student_id = ${add(viewer.id)}`);
  else if (viewer.role === ROLES.ADMIN) where.push("o.status <> 'DRAFT'");
  else where.push('FALSE');
  return { from, where };
}

/** Views by request kind, the same for every role. */
const KIND_VIEWS = { emergency: "o.request_type = 'EMERGENCY'", holiday: "o.day_type = 'HOLIDAY'", working: "o.day_type = 'WORKING_DAY'" };

/** Named list views. Dashboard cards count with the same conditions the linked lists use. */
export function viewSql(viewer, view) {
  if (viewer.role === ROLES.WARDEN) {
    // The warden decides, and also oversees every approved outpass of their hostels.
    const own = {
      pending: "mine.status = 'PENDING'",
      rejected: "mine.status = 'REJECTED'",
      history: "mine.status IN ('APPROVED', 'REJECTED') OR (mine.id IS NULL AND o.final_approved_at IS NOT NULL)",
      forwarded: 'FALSE',
      ...KIND_VIEWS,
    }[view];
    if (own) return own;
  } else if (levelForRole(viewer.role)) {
    return {
      pending: "mine.status = 'PENDING'",
      approved: "mine.status = 'APPROVED'",
      rejected: "mine.status = 'REJECTED'",
      history: "mine.status IN ('APPROVED', 'REJECTED')",
      // Approved by the viewer and still waiting for a later stage.
      forwarded: `mine.status = 'APPROVED' AND o.status IN (${list(PENDING_STATUSES)})`,
      ...KIND_VIEWS,
    }[view];
  }
  return {
    pending: `o.status IN (${list(PENDING_STATUSES)})`,
    approved: 'o.final_approved_at IS NOT NULL',
    valid: "o.status = 'APPROVED' AND o.requested_return_at > now()",
    upcoming: "o.status = 'APPROVED' AND o.requested_exit_at > now()",
    rejected: `o.status IN (${list(REJECTED_STATUSES)})`,
    generated: "o.document_status = 'GENERATED'",
    history: `o.status <> 'DRAFT' AND o.status NOT IN (${list(PENDING_STATUSES)})`,
    drafts: "o.status = 'DRAFT'",
    submitted: "o.status <> 'DRAFT'",
    ...KIND_VIEWS,
  }[view];
}

/** Outpasses a warden may hear about: at or past their stage. Needs `o`. */
export const WARDEN_VISIBLE_SQL = "(o.final_approved_at IS NOT NULL OR o.status IN ('PENDING_WARDEN', 'REJECTED_BY_WARDEN'))";

/** Delivery state of a warden notification; needs `x` (outpass_notifications), `n` and `d`. */
export const WARDEN_STATUS_SQL = `CASE WHEN x.acknowledged_at IS NOT NULL THEN 'ACKNOWLEDGED' WHEN n.read_at IS NOT NULL THEN 'READ'
  WHEN d.status = 'failed' THEN 'FAILED' WHEN d.status = 'pending' THEN 'PENDING' ELSE 'SENT' END`;
export const WARDEN_JOINS = `JOIN notifications n ON n.id = x.notification_id
  LEFT JOIN notification_deliveries d ON d.notification_id = n.id AND d.channel = 'email'`;
export const IS_WARDEN_NOTICE = `x.recipient_role = 'warden' AND x.notification_type = '${WARDEN_TYPE}'`;

// ─── Assignment resolution ──────────────────────────────────────────────────

/** The student's current details and approval authorities, with each account's state. */
export async function resolveAuthorities(studentId, db = pool) {
  const { rows } = await db.query(
    `SELECT v.*, m.full_name AS mentor_name, m.is_active AND m.deleted_at IS NULL AS mentor_active,
            hd.full_name AS hod_name, hd.is_active AND hd.deleted_at IS NULL AS hod_active,
            dn.full_name AS dean_name, dn.is_active AND dn.deleted_at IS NULL AS dean_active,
            ad.full_name AS ad_name, ad.is_active AND ad.deleted_at IS NULL AS ad_active,
            w.full_name AS warden_name, w.is_active AND w.deleted_at IS NULL AS warden_active
       FROM student_outpass_authorities v
       LEFT JOIN users m ON m.id = v.mentor_id LEFT JOIN users hd ON hd.id = v.hod_id
       LEFT JOIN users dn ON dn.id = v.dean_id LEFT JOIN users w ON w.id = v.warden_id LEFT JOIN users ad ON ad.id = v.ad_id
      WHERE v.student_id = $1`,
    [studentId],
  );
  return rows[0] ?? null;
}

/** What stops this student from applying, in words an administrator can act on. Empty = ready. `roles` = the stages the workflow needs. */
export function assignmentProblems(a, roles = LEVELS.map((l) => l.role)) {
  const problems = [];
  if (!a.room_id) problems.push({ key: 'room', message: 'No hostel room is assigned to you.' });
  if (!a.department_id) problems.push({ key: 'department', message: `Your department "${a.department}" is not in the university's department list.` });
  for (const [key, label] of LEVELS.filter((l) => roles.includes(l.role)).map((l) => [l.role, l.label])) {
    if (!a[`${key}_id`]) {
      if (key === 'warden' ? a.room_id : a.department_id) problems.push({ key, message: `No ${label} is assigned to you.` });
    } else if (!a[`${key}_active`]) problems.push({ key, message: `Your assigned ${label} (${a[`${key}_name`]}) no longer has an active account.` });
  }
  return problems;
}
