import { REOPENABLE_BY_STUDENT, STATUS_LABELS, TERMINAL_STATUSES } from '../../constants/complaints.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * The complaint lifecycle: which role may move a complaint from which statuses,
 * and to where. Every status change in the system goes through this table and
 * is re-checked on the server (the UI only uses it to decide which buttons to show).
 *
 *   submitted → reviewed (forwarded) → assigned → accepted → in_progress
 *     → completed → admin_review ("Pending Verification") → resolved
 *     → verified (student confirms) → closed
 *   plus rejected / cancelled (closing) and reopened (same ticket, back into the queue).
 *
 * "Completed" is recorded by staff and immediately followed by a system move to
 * "Pending Verification": work is never resolved until a supervisor (or the
 * estate manager / admin) verifies it.
 */
const TRIAGE = ['submitted', 'reopened'];
const ASSIGNABLE = ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress'];

export const TRANSITIONS = Object.freeze({
  review: {
    to: 'reviewed',
    roles: { admin: TRIAGE, warden: TRIAGE, estate_manager: TRIAGE, supervisor: TRIAGE },
  },
  assign: { to: 'assigned', roles: { admin: ASSIGNABLE, supervisor: ASSIGNABLE } },
  accept: { to: 'accepted', roles: { staff: ['assigned'] } },
  start: { to: 'in_progress', roles: { staff: ['accepted'] } },
  complete: { to: 'completed', roles: { staff: ['in_progress'] } },
  approve: {
    to: 'resolved',
    roles: { admin: ['admin_review'], estate_manager: ['admin_review'], supervisor: ['admin_review'] },
  },
  rework: {
    to: 'in_progress',
    roles: { admin: ['admin_review'], estate_manager: ['admin_review'], supervisor: ['admin_review'] },
  },
  confirm: { to: 'verified', roles: { student: ['resolved'] } },
  close: {
    to: 'closed',
    roles: {
      admin: ['resolved', 'verified'],
      warden: ['resolved', 'verified'],
      estate_manager: ['resolved', 'verified'],
      supervisor: ['resolved', 'verified'],
      system: ['resolved', 'verified'],
    },
  },
  reject: {
    to: 'rejected',
    roles: {
      admin: ['submitted', 'reviewed', 'reopened', 'assigned'],
      warden: ['submitted', 'reviewed', 'reopened'],
    },
  },
  cancel: {
    to: 'cancelled',
    roles: { admin: ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress', 'admin_review'] },
  },
  reopen: {
    to: 'reopened',
    roles: { admin: ['resolved', 'verified', 'closed', 'rejected', 'cancelled'], student: [...REOPENABLE_BY_STUDENT] },
  },
});

/**
 * Actions that record an event without (necessarily) changing the status.
 * forward:  choose the responsible department / supervisor (moves submitted|reopened → reviewed)
 * escalate: raise the escalation level and alert senior management
 */
export const EVENT_ACTIONS = Object.freeze({
  forward: { roles: ['admin', 'warden', 'estate_manager'], statuses: ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress', 'admin_review'] },
  escalate: { roles: ['admin', 'warden', 'estate_manager', 'supervisor'], statuses: ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress', 'completed', 'admin_review'] },
  priority: { roles: ['admin', 'warden', 'estate_manager', 'supervisor'] },
  remark: { roles: ['admin', 'warden', 'estate_manager', 'supervisor'] },
});

const VERBS = {
  review: 'reviewed',
  assign: 'assigned',
  accept: 'accepted',
  start: 'started',
  complete: 'completed',
  approve: 'verified',
  rework: 'sent back for rework',
  confirm: 'confirmed',
  close: 'closed',
  reject: 'rejected',
  cancel: 'cancelled',
  reopen: 'reopened',
  forward: 'forwarded',
  escalate: 'escalated',
};

export function canTransition(action, role, status) {
  return TRANSITIONS[action]?.roles[role]?.includes(status) ?? false;
}

export function canPerformEvent(action, role, status) {
  const rule = EVENT_ACTIONS[action];
  if (!rule || !rule.roles.includes(role)) return false;
  return rule.statuses ? rule.statuses.includes(status) : !isTerminal(status);
}

const notAllowed = (action) =>
  ApiError.forbidden(`Your role is not allowed to ${ACTION_PHRASES[action] ?? action.replace('_', ' ')} complaints.`, 'ACTION_NOT_ALLOWED');
const ACTION_PHRASES = { review: 'review', assign: 'assign', approve: 'verify', rework: 'send back', close: 'close', reject: 'reject', cancel: 'cancel', reopen: 'reopen', forward: 'forward', escalate: 'escalate' };

/** 403 when the role may never take this action; 409 when it may, but not in the current status. */
export function assertTransition(action, role, status) {
  if (!TRANSITIONS[action]?.roles[role]) throw notAllowed(action);
  if (!canTransition(action, role, status)) {
    throw ApiError.conflict(
      `This complaint is ${STATUS_LABELS[status] ?? status}, so it can't be ${VERBS[action] ?? action} now.`,
      'INVALID_TRANSITION',
    );
  }
}

export function assertEvent(action, role, status) {
  if (!EVENT_ACTIONS[action]?.roles.includes(role)) throw notAllowed(action);
  if (!canPerformEvent(action, role, status)) {
    throw ApiError.conflict(
      `This complaint is ${STATUS_LABELS[status] ?? status}, so it can't be ${VERBS[action] ?? action} now.`,
      'INVALID_TRANSITION',
    );
  }
}

export const isTerminal = (status) => TERMINAL_STATUSES.includes(status);

/** Persist a status change and its timeline entry. */
export async function changeStatus(db, complaint, toStatus, { actorId = null, actorRole, note = null, event = 'status_changed', metadata = {} }) {
  await db.query(
    `UPDATE complaints
        SET status = $2::text,
            status_changed_at = now(),
            last_activity_at = now(),
            resolved_at = CASE WHEN $2::text = 'resolved' THEN now() WHEN $2::text = 'reopened' THEN NULL ELSE resolved_at END,
            verified_at = CASE WHEN $2::text = 'verified' THEN now() WHEN $2::text = 'reopened' THEN NULL ELSE verified_at END,
            closed_at = CASE WHEN $2::text IN ('closed', 'rejected', 'cancelled') THEN now() WHEN $2::text = 'reopened' THEN NULL ELSE closed_at END,
            last_reopened_at = CASE WHEN $2::text = 'reopened' THEN now() ELSE last_reopened_at END,
            reopen_count = reopen_count + CASE WHEN $2::text = 'reopened' THEN 1 ELSE 0 END
      WHERE id = $1`,
    [complaint.id, toStatus],
  );
  await db.query(
    `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, actor_role, note, event, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [complaint.id, complaint.status, toStatus, actorId, actorRole, note, event, JSON.stringify(metadata)],
  );
  complaint.status = toStatus;
}

/** Record a timeline event that does not change the status (forwarded, supervisor assigned, escalated…). */
export async function recordEvent(db, complaint, event, { actorId = null, actorRole, note = null, metadata = {} }) {
  await db.query('UPDATE complaints SET last_activity_at = now() WHERE id = $1', [complaint.id]);
  await db.query(
    `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, actor_role, note, event, metadata)
     VALUES ($1, $2, $2, $3, $4, $5, $6, $7)`,
    [complaint.id, complaint.status, actorId, actorRole, note, event, JSON.stringify(metadata)],
  );
}

const MANAGER_ACTIONS = ['review', 'assign', 'approve', 'rework', 'close', 'reject', 'cancel', 'reopen'];

/**
 * Which actions the viewer may take right now — used by the UI to show buttons.
 * The server re-checks every action (role, status and scope) when it is performed.
 */
export function availableActions(viewer, complaint, { openAssignment, reopenAllowed = true }) {
  const status = complaint.status;
  const actions = [];
  const role = viewer.role;

  if (['admin', 'warden', 'estate_manager', 'supervisor'].includes(role)) {
    for (const action of MANAGER_ACTIONS) {
      if (canTransition(action, role, status)) actions.push(action);
    }
    for (const action of ['forward', 'escalate', 'priority', 'remark']) {
      if (canPerformEvent(action, role, status) || (action === 'remark' && EVENT_ACTIONS.remark.roles.includes(role))) {
        actions.push(action);
      }
    }
  } else if (role === 'staff') {
    const mine = openAssignment?.staff_id === viewer.id;
    if (mine) {
      for (const action of ['accept', 'start', 'complete']) {
        if (canTransition(action, 'staff', status)) actions.push(action);
      }
      if (!isTerminal(status)) actions.push('remark');
      if (['accepted', 'in_progress'].includes(status)) actions.push('upload');
    }
  } else if (role === 'student') {
    if (canTransition('confirm', 'student', status)) actions.push('confirm');
    if (reopenAllowed && canTransition('reopen', 'student', status)) actions.push('reopen');
    if (['resolved', 'verified', 'closed'].includes(status)) actions.push('feedback');
  }
  return [...new Set(actions)];
}
