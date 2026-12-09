/** Outpass states and approval stages. Migration 010's triggers enforce the same rules. */
export const PENDING_STATUSES = Object.freeze(['PENDING_MENTOR', 'PENDING_HOD', 'PENDING_AD', 'PENDING_DEAN', 'PENDING_EMERGENCY_APPROVAL', 'PENDING_WARDEN']);
export const REJECTED_STATUSES = Object.freeze(['REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_AD', 'REJECTED_BY_DEAN', 'REJECTED_BY_WARDEN']);
export const OUTPASS_STATUSES = Object.freeze([
  'DRAFT', ...PENDING_STATUSES, 'APPROVED', ...REJECTED_STATUSES, 'CANCELLED', 'EXPIRED', 'REVOKED',
]);

export const STATUS_LABELS = Object.freeze({
  DRAFT: 'Draft',
  PENDING_MENTOR: 'Pending Mentor approval',
  PENDING_HOD: 'Pending HOD approval',
  PENDING_AD: 'Pending AD approval',
  PENDING_DEAN: 'Pending Dean approval',
  PENDING_EMERGENCY_APPROVAL: 'Pending emergency authorization',
  PENDING_WARDEN: 'Pending Hostel Warden approval',
  APPROVED: 'Approved',
  REJECTED_BY_MENTOR: 'Rejected by Mentor',
  REJECTED_BY_HOD: 'Rejected by HOD',
  REJECTED_BY_AD: 'Rejected by AD',
  REJECTED_BY_DEAN: 'Rejected by Dean',
  REJECTED_BY_WARDEN: 'Rejected by Hostel Warden',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
});

/** Stage statuses that let the request move past the stage. */
export const DONE_STAGE = Object.freeze(['APPROVED', 'SKIPPED_BY_POLICY', 'BYPASSED_WITH_AUTHORIZATION']);

/**
 * Every approval stage, in canonical order. `level` is the stage's fixed
 * number (outpass_approvals.approval_level); which stages a request has
 * depends on its workflow (outpass.workflow.js).
 */
export const LEVELS = Object.freeze([
  { level: 1, role: 'mentor', key: 'MENTOR', label: 'Mentor', column: 'mentor_id', nameKey: 'mentorName', pending: 'PENDING_MENTOR', rejected: 'REJECTED_BY_MENTOR' },
  { level: 2, role: 'hod', key: 'HOD', label: 'HOD', column: 'hod_id', nameKey: 'hodName', pending: 'PENDING_HOD', rejected: 'REJECTED_BY_HOD' },
  { level: 3, role: 'ad', key: 'AD', label: 'AD', column: 'ad_id', nameKey: 'adName', pending: 'PENDING_AD', rejected: 'REJECTED_BY_AD' },
  { level: 4, role: 'dean', key: 'DEAN', label: 'Dean', column: 'dean_id', nameKey: 'deanName', pending: 'PENDING_DEAN', rejected: 'REJECTED_BY_DEAN' },
  { level: 5, role: 'warden', key: 'WARDEN', label: 'Hostel Warden', column: 'warden_id', nameKey: 'wardenName', pending: 'PENDING_WARDEN', rejected: 'REJECTED_BY_WARDEN' },
]);
/** Stages whose approvers come from academic assignments (mentor / HOD / AD / dean). */
export const FACULTY_LEVELS = Object.freeze(LEVELS.slice(0, 4));
export const WARDEN_LEVEL = LEVELS[4];
export const levelForRole = (role) => LEVELS.find((level) => level.role === role) ?? null;
export const levelForKey = (key) => LEVELS.find((level) => level.key === key) ?? null;

/** Legacy (before 009): the warden was informed after the Dean's approval. Kept to read old records. */
export const WARDEN_TYPE = 'outpass.warden_informed';
