/** Outpass states and approval levels. The database triggers in migration 008 enforce the same rules. */
export const PENDING_STATUSES = Object.freeze(['PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN']);
export const REJECTED_STATUSES = Object.freeze(['REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_DEAN']);
export const OUTPASS_STATUSES = Object.freeze([
  'DRAFT', ...PENDING_STATUSES, 'APPROVED', ...REJECTED_STATUSES, 'CANCELLED', 'EXPIRED', 'REVOKED',
]);

export const STATUS_LABELS = Object.freeze({
  DRAFT: 'Draft',
  PENDING_MENTOR: 'Pending Mentor approval',
  PENDING_HOD: 'Pending HOD approval',
  PENDING_DEAN: 'Pending Dean approval',
  APPROVED: 'Approved',
  REJECTED_BY_MENTOR: 'Rejected by Mentor',
  REJECTED_BY_HOD: 'Rejected by HOD',
  REJECTED_BY_DEAN: 'Rejected by Dean',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  REVOKED: 'Revoked',
});

/**
 * The only approval levels, in order. The Hostel Warden is informed after the
 * Dean's approval and is deliberately not a level.
 */
export const LEVELS = Object.freeze([
  { level: 1, role: 'mentor', key: 'MENTOR', label: 'Mentor', column: 'mentor_id', nameKey: 'mentorName', pending: 'PENDING_MENTOR', approved: 'PENDING_HOD', rejected: 'REJECTED_BY_MENTOR' },
  { level: 2, role: 'hod', key: 'HOD', label: 'HOD', column: 'hod_id', nameKey: 'hodName', pending: 'PENDING_HOD', approved: 'PENDING_DEAN', rejected: 'REJECTED_BY_HOD' },
  { level: 3, role: 'dean', key: 'DEAN', label: 'Dean', column: 'dean_id', nameKey: 'deanName', pending: 'PENDING_DEAN', approved: 'APPROVED', rejected: 'REJECTED_BY_DEAN' },
]);
export const levelForRole = (role) => LEVELS.find((level) => level.role === role) ?? null;

export const WARDEN_TYPE = 'outpass.warden_informed';
