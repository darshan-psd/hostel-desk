// Labels and badge tones for complaint states. Mirrors the server constants.

export const COMPLAINT_STATUS = Object.freeze({
  submitted: { label: 'Submitted', tone: 'blue' },
  reviewed: { label: 'Reviewed', tone: 'indigo' },
  assigned: { label: 'Assigned', tone: 'violet' },
  accepted: { label: 'Accepted', tone: 'cyan' },
  in_progress: { label: 'In Progress', tone: 'amber' },
  completed: { label: 'Completed', tone: 'teal' },
  admin_review: { label: 'Admin Review', tone: 'orange' },
  resolved: { label: 'Resolved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  reopened: { label: 'Reopened', tone: 'rose' },
  cancelled: { label: 'Cancelled', tone: 'gray' },
});

/** Choices on the Raise Complaint form. */
export const PRIORITY_OPTIONS = Object.freeze([
  { value: 'low', label: 'Low', hint: 'Minor — can wait a few days' },
  { value: 'medium', label: 'Medium', hint: 'Affects daily use' },
  { value: 'high', label: 'High', hint: 'Needs attention within a day' },
  { value: 'emergency', label: 'Emergency', hint: 'Safety risk: sparks, flooding, no water' },
]);

/**
 * How statuses roll up into the student's summary (mirrors server STATUS_GROUPS).
 * Colours were checked with the data-viz palette validator for colour-vision
 * deficiency separation; "closed" is a deliberate de-emphasis grey. Every
 * segment is also labelled with its name and count, so colour is never the only cue.
 */
export const STATUS_GROUPS = Object.freeze([
  { key: 'pending', label: 'Pending', hint: 'Waiting for work to start', color: '#257de0' },
  { key: 'inProgress', label: 'In progress', hint: 'Being fixed or awaiting sign-off', color: '#f2a600' },
  { key: 'resolved', label: 'Resolved', hint: 'Fixed and approved', color: '#008a17' },
  { key: 'closed', label: 'Rejected / cancelled', hint: 'Closed without a fix', color: '#94a3b8' },
]);

export const PRIORITY = Object.freeze({
  low: { label: 'Low', tone: 'gray' },
  medium: { label: 'Medium', tone: 'blue' },
  high: { label: 'High', tone: 'orange' },
  emergency: { label: 'Emergency', tone: 'red' },
});

export const PRIORITY_SELECT = Object.freeze(Object.entries(PRIORITY).map(([value, meta]) => ({ value, label: meta.label })));

/** The main path a complaint travels, shown as a progress stepper. */
export const LIFECYCLE_STEPS = Object.freeze([
  { status: 'submitted', label: 'Submitted' },
  { status: 'reviewed', label: 'Reviewed' },
  { status: 'assigned', label: 'Assigned' },
  { status: 'accepted', label: 'Accepted' },
  { status: 'in_progress', label: 'In Progress' },
  { status: 'completed', label: 'Completed' },
  { status: 'admin_review', label: 'Admin Review' },
  { status: 'resolved', label: 'Resolved' },
]);

/** Status filter options: named groups first, then individual statuses. */
export const STATUS_FILTER_OPTIONS = Object.freeze([
  { value: 'group:open', label: 'All open' },
  { value: 'group:awaitingAssignment', label: 'Awaiting assignment' },
  { value: 'group:assigned', label: 'Assigned / accepted' },
  { value: 'group:awaitingReview', label: 'Awaiting admin review' },
  { value: 'group:history', label: 'Closed (resolved, rejected, cancelled)' },
  ...Object.entries(COMPLAINT_STATUS).map(([value, meta]) => ({ value: `status:${value}`, label: meta.label })),
]);

/** Student-friendly status filters. */
export const STUDENT_STATUS_FILTERS = Object.freeze([
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'inProgress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Rejected / cancelled' },
]);

export const REMARK_VISIBILITY = Object.freeze({
  all: { label: 'Everyone', hint: 'Student, staff and admins' },
  staff_admin: { label: 'Staff & admins', hint: 'Hidden from the student' },
  admin_only: { label: 'Admins only', hint: 'Internal note' },
});

export const ROLE_LABELS = Object.freeze({ student: 'Student', admin: 'Hostel office', staff: 'Maintenance', system: 'System' });
