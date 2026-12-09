/** Outpass states and approval levels. The database triggers in migration 008 enforce the same rules. */
export const PENDING_STATUSES = Object.freeze(['PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN', 'PENDING_WARDEN']);
export const REJECTED_STATUSES = Object.freeze(['REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_DEAN', 'REJECTED_BY_WARDEN']);
export const OUTPASS_STATUSES = Object.freeze([
  'DRAFT', ...PENDING_STATUSES, 'APPROVED', ...REJECTED_STATUSES, 'CANCELLED', 'EXPIRED', 'REVOKED',
]);

export const STATUS_LABELS = Object.freeze({
  DRAFT: 'Draft',
  PENDING_MENTOR: 'Pending Mentor approval',
  PENDING_HOD: 'Pending HOD approval',
  PENDING_DEAN: 'Pending Dean approval',
  PENDING_WARDEN: 'Pending Hostel Warden approval',
  APPROVED: 'Approved',
  REJECTED_BY_MENTOR: 'Rejected by Mentor',
  REJECTED_BY_HOD: 'Rejected by HOD',
  REJECTED_BY_DEAN: 'Rejected by Dean',
  REJECTED_BY_WARDEN: 'Rejected by Hostel Warden',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
});

/**
 * The approval levels, in order (migration 009 added the warden). Mentor, HOD
 * and Dean come from academic assignments; the warden is the one covering the
 * student's hostel / block, captured at submission.
 */
export const LEVELS = Object.freeze([
  { level: 1, role: 'mentor', key: 'MENTOR', label: 'Mentor', column: 'mentor_id', nameKey: 'mentorName', pending: 'PENDING_MENTOR', approved: 'PENDING_HOD', rejected: 'REJECTED_BY_MENTOR' },
  { level: 2, role: 'hod', key: 'HOD', label: 'HOD', column: 'hod_id', nameKey: 'hodName', pending: 'PENDING_HOD', approved: 'PENDING_DEAN', rejected: 'REJECTED_BY_HOD' },
  { level: 3, role: 'dean', key: 'DEAN', label: 'Dean', column: 'dean_id', nameKey: 'deanName', pending: 'PENDING_DEAN', approved: 'PENDING_WARDEN', rejected: 'REJECTED_BY_DEAN' },
  { level: 4, role: 'warden', key: 'WARDEN', label: 'Hostel Warden', column: 'warden_id', nameKey: 'wardenName', pending: 'PENDING_WARDEN', approved: 'APPROVED', rejected: 'REJECTED_BY_WARDEN' },
]);
/** Levels whose approvers come from academic assignments (mentor / HOD / dean). */
export const FACULTY_LEVELS = Object.freeze(LEVELS.slice(0, 3));
export const WARDEN_LEVEL = LEVELS[3];
export const levelForRole = (role) => LEVELS.find((level) => level.role === role) ?? null;

/** Legacy (before 009): the warden was informed after the Dean's approval. Kept to read old records. */
export const WARDEN_TYPE = 'outpass.warden_informed';
