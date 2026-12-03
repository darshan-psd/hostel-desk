import { STATUS_LABELS, TERMINAL_STATUSES } from '../../constants/complaints.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * The complaint lifecycle: which role may move a complaint from which statuses,
 * and to where. Every status change in the system goes through this table.
 *
 *   Submitted → Reviewed → Assigned → Accepted → In Progress → Completed → Admin Review → Resolved
 *   plus Rejected / Cancelled (closing) and Reopened (back into the queue).
 *
 * "Completed" is recorded by staff and immediately followed by a system move to
 * "Admin Review": work is never marked Resolved until an admin approves it.
 */
export const TRANSITIONS = Object.freeze({
  review: { to: 'reviewed', roles: { admin: ['submitted', 'reopened'] } },
  assign: { to: 'assigned', roles: { admin: ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress'] } },
  accept: { to: 'accepted', roles: { staff: ['assigned'] } },
  start: { to: 'in_progress', roles: { staff: ['accepted'] } },
  complete: { to: 'completed', roles: { staff: ['in_progress'] } },
  approve: { to: 'resolved', roles: { admin: ['admin_review'] } },
  rework: { to: 'in_progress', roles: { admin: ['admin_review'] } },
  reject: { to: 'rejected', roles: { admin: ['submitted', 'reviewed', 'reopened', 'assigned'] } },
  cancel: {
    to: 'cancelled',
    roles: { admin: ['submitted', 'reviewed', 'reopened', 'assigned', 'accepted', 'in_progress', 'admin_review'] },
  },
  reopen: { to: 'reopened', roles: { admin: ['resolved', 'rejected', 'cancelled'], student: ['resolved'] } },
});

const VERBS = {
  review: 'reviewed',
  assign: 'assigned',
  accept: 'accepted',
  start: 'started',
  complete: 'completed',
  approve: 'approved',
  rework: 'sent back for rework',
  reject: 'rejected',
  cancel: 'cancelled',
  reopen: 'reopened',
};

export function canTransition(action, role, status) {
  return TRANSITIONS[action]?.roles[role]?.includes(status) ?? false;
}

export function assertTransition(action, role, status) {
  if (!canTransition(action, role, status)) {
    throw ApiError.conflict(
      `This complaint is ${STATUS_LABELS[status] ?? status}, so it can't be ${VERBS[action] ?? action} now.`,
      'INVALID_TRANSITION',
    );
  }
}

export const isTerminal = (status) => TERMINAL_STATUSES.includes(status);

/** Persist a status change and its history entry. */
export async function changeStatus(db, complaint, toStatus, { actorId = null, actorRole, note = null }) {
  await db.query(
    `UPDATE complaints
        SET status = $2::text,
            status_changed_at = now(),
            resolved_at = CASE WHEN $2::text = 'resolved' THEN now() WHEN $2::text = 'reopened' THEN NULL ELSE resolved_at END,
            reopen_count = reopen_count + CASE WHEN $2::text = 'reopened' THEN 1 ELSE 0 END
      WHERE id = $1`,
    [complaint.id, toStatus],
  );
  await db.query(
    `INSERT INTO complaint_status_history (complaint_id, from_status, to_status, changed_by, actor_role, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [complaint.id, complaint.status, toStatus, actorId, actorRole, note],
  );
  complaint.status = toStatus;
}

/**
 * Which actions the viewer may take right now — used by the UI to show buttons.
 * The server re-checks every action when it is performed.
 */
export function availableActions(viewer, complaint, { openAssignment }) {
  const status = complaint.status;
  const actions = [];
  if (viewer.role === 'admin') {
    for (const action of Object.keys(TRANSITIONS)) {
      if (canTransition(action, 'admin', status)) actions.push(action);
    }
    if (!isTerminal(status)) actions.push('priority');
    actions.push('remark');
  } else if (viewer.role === 'staff') {
    const mine = openAssignment?.staff_id === viewer.id;
    if (mine) {
      for (const action of ['accept', 'start', 'complete']) {
        if (canTransition(action, 'staff', status)) actions.push(action);
      }
      if (!isTerminal(status)) actions.push('remark');
      if (['accepted', 'in_progress'].includes(status)) actions.push('upload');
    }
  } else if (viewer.role === 'student') {
    if (canTransition('reopen', 'student', status)) actions.push('reopen');
    if (status === 'resolved') actions.push('feedback');
  }
  return actions;
}
