// Mirrors the complaint_status / complaint_priority domains in the database.

export const COMPLAINT_STATUS = Object.freeze({
  SUBMITTED: 'submitted',
  REVIEWED: 'reviewed',
  ASSIGNED: 'assigned',
  ACCEPTED: 'accepted',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  ADMIN_REVIEW: 'admin_review',
  RESOLVED: 'resolved',
  REJECTED: 'rejected',
  REOPENED: 'reopened',
  CANCELLED: 'cancelled',
});

export const COMPLAINT_STATUSES = Object.freeze(Object.values(COMPLAINT_STATUS));

export const STATUS_LABELS = Object.freeze({
  submitted: 'Submitted',
  reviewed: 'Reviewed',
  assigned: 'Assigned',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  completed: 'Completed',
  admin_review: 'Admin Review',
  resolved: 'Resolved',
  rejected: 'Rejected',
  reopened: 'Reopened',
  cancelled: 'Cancelled',
});

/** Statuses after which no further work happens (unless reopened). */
export const TERMINAL_STATUSES = Object.freeze([
  COMPLAINT_STATUS.RESOLVED,
  COMPLAINT_STATUS.REJECTED,
  COMPLAINT_STATUS.CANCELLED,
]);

export const OPEN_STATUSES = Object.freeze(COMPLAINT_STATUSES.filter((status) => !TERMINAL_STATUSES.includes(status)));

/**
 * How statuses roll up into the summary figures students see.
 *   pending     – waiting for work to start
 *   inProgress  – work underway or awaiting admin sign-off
 *   resolved    – done
 *   closed      – rejected or cancelled
 */
export const STATUS_GROUPS = Object.freeze({
  pending: ['submitted', 'reviewed', 'assigned', 'accepted', 'reopened'],
  inProgress: ['in_progress', 'completed', 'admin_review'],
  resolved: ['resolved'],
  closed: ['rejected', 'cancelled'],
});

/** The admin dashboard's view of the pipeline (each card links to a filtered list). */
export const ADMIN_STATUS_GROUPS = Object.freeze({
  pending: ['submitted', 'reviewed', 'reopened'],
  assigned: ['assigned', 'accepted'],
  inProgress: ['in_progress'],
  awaitingReview: ['completed', 'admin_review'],
  resolved: ['resolved'],
  closed: ['rejected', 'cancelled'],
});

/** Named groups accepted by list filters (?group=…). */
export const FILTER_GROUPS = Object.freeze({
  ...STATUS_GROUPS,
  open: OPEN_STATUSES,
  history: ['resolved', 'rejected', 'cancelled'],
  awaitingReview: ADMIN_STATUS_GROUPS.awaitingReview,
  awaitingAssignment: ADMIN_STATUS_GROUPS.pending,
  assigned: ADMIN_STATUS_GROUPS.assigned,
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
