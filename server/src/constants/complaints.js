// Mirrors the complaint_status / complaint_priority domains in the database.

/**
 * Lifecycle (brief → this system):
 *   SUBMITTED   → submitted
 *   (triage)    → reviewed      "Under Review": forwarded to a department / supervisor
 *   ASSIGNED    → assigned      staff assigned
 *   ACCEPTED    → accepted
 *   IN_PROGRESS → in_progress
 *   RESOLVED    → completed → admin_review ("Pending Verification" by the supervisor) → resolved
 *   VERIFIED    → verified      the student confirmed the fix
 *   CLOSED      → closed        final closure (manager, or automatically after the confirmation window)
 *   REOPENED    → reopened      same complaint, same ticket
 */
export const COMPLAINT_STATUS = Object.freeze({
  SUBMITTED: 'submitted',
  REVIEWED: 'reviewed',
  ASSIGNED: 'assigned',
  ACCEPTED: 'accepted',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  ADMIN_REVIEW: 'admin_review',
  RESOLVED: 'resolved',
  VERIFIED: 'verified',
  CLOSED: 'closed',
  REJECTED: 'rejected',
  REOPENED: 'reopened',
  CANCELLED: 'cancelled',
});

export const COMPLAINT_STATUSES = Object.freeze(Object.values(COMPLAINT_STATUS));

export const STATUS_LABELS = Object.freeze({
  submitted: 'Submitted',
  reviewed: 'Under Review',
  assigned: 'Assigned',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  completed: 'Work Completed',
  admin_review: 'Pending Verification',
  resolved: 'Resolved',
  verified: 'Verified',
  closed: 'Closed',
  rejected: 'Rejected',
  reopened: 'Reopened',
  cancelled: 'Cancelled',
});

/** The fix is done (awaiting confirmation, confirmed, or closed). */
export const DONE_STATUSES = Object.freeze(['resolved', 'verified', 'closed']);

/** Statuses after which no further work happens (unless reopened). */
export const TERMINAL_STATUSES = Object.freeze([...DONE_STATUSES, 'rejected', 'cancelled']);

export const OPEN_STATUSES = Object.freeze(COMPLAINT_STATUSES.filter((status) => !TERMINAL_STATUSES.includes(status)));

/** A student may reopen from these statuses (same ticket). */
export const REOPENABLE_BY_STUDENT = Object.freeze([...DONE_STATUSES]);

const sqlList = (values) => `(${values.map((value) => `'${value}'`).join(', ')})`;
/** SQL fragments built from the constants above (values are fixed, never user input). */
export const SQL = Object.freeze({
  TERMINAL: sqlList(TERMINAL_STATUSES),
  DONE: sqlList(DONE_STATUSES),
  OPEN: (alias = 'c') => `${alias}.status NOT IN ${sqlList(TERMINAL_STATUSES)}`,
});

/**
 * How statuses roll up into the summary figures students see.
 *   pending     – waiting for work to start
 *   inProgress  – work underway or awaiting verification
 *   resolved    – fixed (awaiting confirmation, confirmed or closed)
 *   closed      – rejected or cancelled (kept as "closed" for API compatibility)
 */
export const STATUS_GROUPS = Object.freeze({
  pending: ['submitted', 'reviewed', 'assigned', 'accepted', 'reopened'],
  inProgress: ['in_progress', 'completed', 'admin_review'],
  resolved: [...DONE_STATUSES],
  closed: ['rejected', 'cancelled'],
});

/** The management dashboard's view of the pipeline (each card links to a filtered list). */
export const ADMIN_STATUS_GROUPS = Object.freeze({
  pending: ['submitted', 'reviewed', 'reopened'],
  assigned: ['assigned', 'accepted'],
  inProgress: ['in_progress'],
  awaitingReview: ['completed', 'admin_review'],
  resolved: [...DONE_STATUSES],
  closed: ['rejected', 'cancelled'],
});

/** Named groups accepted by list filters (?group=…). */
export const FILTER_GROUPS = Object.freeze({
  ...STATUS_GROUPS,
  open: OPEN_STATUSES,
  history: [...TERMINAL_STATUSES],
  awaitingReview: ADMIN_STATUS_GROUPS.awaitingReview,
  awaitingAssignment: ADMIN_STATUS_GROUPS.pending,
  assigned: ADMIN_STATUS_GROUPS.assigned,
  awaitingConfirmation: ['resolved'],
  awaitingClosure: ['resolved', 'verified'],
  reopened: ['reopened'],
});

export const PRIORITY = Object.freeze({
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  EMERGENCY: 'emergency',
});

export const PRIORITIES = Object.freeze(Object.values(PRIORITY));

export const PRIORITY_LABELS = Object.freeze({ low: 'Low', medium: 'Medium', high: 'High', emergency: 'Emergency' });

export const REMARK_VISIBILITY = Object.freeze(['all', 'staff_admin', 'admin_only']);

/** Ticket ids: HHD-YYYY-NNNNNN (legacy HMD-YYYY-NNNNN tickets remain valid). */
export const TICKET_PREFIX = 'HHD';
export const TICKET_PATTERN = /^(HHD|HMD)-\d{4}-\d{5,}$/i;
