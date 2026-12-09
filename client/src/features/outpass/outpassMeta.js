import { outpassApiFor } from '@/api/outpass.api.js';
import { ROLES, portalOf } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';

/** Labels, colours and small helpers shared by every outpass page. */
export const OUTPASS_STATUS = Object.freeze({
  DRAFT: { label: 'Draft', tone: 'gray' },
  PENDING_MENTOR: { label: 'Pending Mentor', tone: 'amber' },
  PENDING_HOD: { label: 'Pending HOD', tone: 'orange' },
  PENDING_DEAN: { label: 'Pending Dean', tone: 'violet' },
  PENDING_WARDEN: { label: 'Pending Warden', tone: 'blue' },
  APPROVED: { label: 'Approved', tone: 'green' },
  REJECTED_BY_MENTOR: { label: 'Rejected by Mentor', tone: 'red' },
  REJECTED_BY_HOD: { label: 'Rejected by HOD', tone: 'red' },
  REJECTED_BY_DEAN: { label: 'Rejected by Dean', tone: 'red' },
  REJECTED_BY_WARDEN: { label: 'Rejected by Warden', tone: 'red' },
  CANCELLED: { label: 'Cancelled', tone: 'gray' },
  EXPIRED: { label: 'Expired', tone: 'slate' },
  REVOKED: { label: 'Revoked', tone: 'rose' },
});
export const APPROVAL_STATUS = Object.freeze({
  PENDING: { label: 'Pending', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
  CLOSED: { label: 'Not needed', tone: 'gray' },
});
/** Delivery of the legacy "warden informed" notification (outpasses approved before the warden stage). */
export const NOTICE_STATUS = Object.freeze({
  PENDING: { label: 'Sending', tone: 'amber' },
  SENT: { label: 'Sent', tone: 'blue' },
  READ: { label: 'Read', tone: 'cyan' },
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'green' },
  FAILED: { label: 'Email failed', tone: 'red' },
});
export const DOCUMENT_STATUS = Object.freeze({ NOT_GENERATED: 'Not generated', GENERATING: 'Being generated', GENERATED: 'Generated', FAILED: 'Failed' });
export const EMAIL_STATUS = Object.freeze({ pending: 'Email queued', sent: 'Email sent', failed: 'Email failed', skipped: 'Email turned off' });

/** Approval stages in order; `next` is who an approval goes to. */
export const STAGES = Object.freeze([
  { level: 1, role: ROLES.MENTOR, label: 'Mentor', next: 'HOD', status: 'PENDING_MENTOR' },
  { level: 2, role: ROLES.HOD, label: 'HOD', next: 'Dean', status: 'PENDING_HOD' },
  { level: 3, role: ROLES.DEAN, label: 'Dean', next: 'Hostel Warden', status: 'PENDING_DEAN' },
  { level: 4, role: ROLES.WARDEN, label: 'Hostel Warden', next: null, status: 'PENDING_WARDEN' },
]);
export const stageOf = (role) => STAGES.find((stage) => stage.role === role);

export const YEARS = [1, 2, 3, 4, 5, 6].map((value) => ({ value: String(value), label: `Year ${value}` }));
export const toOptions = (items = []) => items.map((item) => ({ value: String(item.id), label: item.name }));
export const statusOptions = (values = Object.keys(OUTPASS_STATUS)) => values.map((value) => ({ value, label: OUTPASS_STATUS[value].label }));

// Outpass times are the university's wall-clock time on every screen, as they are on the printed document.
const ZONE = 'Asia/Kolkata';
const whenFormat = new Intl.DateTimeFormat('en-IN', { timeZone: ZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
export const when = (value) => (value ? whenFormat.format(new Date(value)) : '—');
/** "2026-12-11T16:00", the value of a datetime-local input. */
export const wallTime = (value) => (value ? new Date(value).toLocaleString('sv-SE', { timeZone: ZONE }).slice(0, 16).replace(' ', 'T') : '');

/** A list address carrying the filters that are set. */
export function withQuery(path, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value !== null && value !== undefined));
  return query.size ? `${path}?${query}` : path;
}

/** A figure's list: the page filters plus its own. No link when the two contradict each other (the figure is then 0). */
export function figureLink(path, filters, own = {}) {
  if (Object.entries(own).some(([key, value]) => filters[key] && filters[key] !== value)) return undefined;
  return withQuery(path, { ...filters, ...own });
}

/** Filters a list, the analytics and the reports all understand, so figures and lists always match. */
export const RECORD_FILTERS = ['search', 'status', 'typeId', 'from', 'to', 'departmentId', 'schoolId', 'academicYear', 'section', 'hostelId', 'room', 'mentorId', 'hodId', 'deanId', 'wardenId', 'documentStatus'];
/** Extra filters of the lists only. They arrive from dashboard cards. */
export const LIST_FILTERS = [...RECORD_FILTERS, 'view', 'wardenStatus', 'approvedFrom', 'approvedTo', 'studentId'];

/** The signed-in role's outpass API and the address of its portal. */
export function useOutpassPortal() {
  const { user } = useAuth();
  return { user, role: user.role, api: outpassApiFor(user.role), base: `/${portalOf(user.role)}`, stage: stageOf(user.role) };
}
