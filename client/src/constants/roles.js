export const ROLES = Object.freeze({
  ADMIN: 'admin',
  WARDEN: 'warden',
  ESTATE_MANAGER: 'estate_manager',
  SUPERVISOR: 'supervisor',
  MENTOR: 'mentor',
  HOD: 'hod',
  AD: 'ad',
  DEAN: 'dean',
  STAFF: 'staff',
  STUDENT: 'student',
});

/** Roles that use the management console (complaints, students, dashboards). */
export const CONSOLE_ROLES = Object.freeze([ROLES.ADMIN, ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR]);
/** Outpass approvers, in approval order. They have no access to the complaint console. */
export const ACADEMIC_ROLES = Object.freeze([ROLES.MENTOR, ROLES.HOD, ROLES.AD, ROLES.DEAN]);
/** Accounts managed on the Management Users page. */
export const MANAGED_ROLES = Object.freeze([...CONSOLE_ROLES, ...ACADEMIC_ROLES]);
export const isConsoleRole = (role) => CONSOLE_ROLES.includes(role);

export const ROLE_META = Object.freeze({
  admin: { label: 'Hostel Coordinator (Admin)', short: 'Admin', portal: 'Admin Portal', home: '/admin' },
  warden: { label: 'Hostel Warden', short: 'Warden', portal: 'Warden Portal', home: '/warden' },
  estate_manager: { label: 'Estate Manager', short: 'Estate Manager', portal: 'Estate Portal', home: '/estate' },
  supervisor: { label: 'Supervisor', short: 'Supervisor', portal: 'Supervisor Portal', home: '/supervisor' },
  mentor: { label: 'Mentor', short: 'Mentor', portal: 'Mentor Portal', home: '/mentor' },
  hod: { label: 'Head of Department', short: 'HOD', portal: 'HOD Portal', home: '/hod' },
  ad: { label: 'AD (Associate Dean)', short: 'AD', portal: 'AD Portal', home: '/ad' },
  dean: { label: 'Dean', short: 'Dean', portal: 'Dean Portal', home: '/dean' },
  staff: { label: 'Maintenance Staff', short: 'Staff', portal: 'Maintenance Portal', home: '/staff' },
  student: { label: 'Student', short: 'Student', portal: 'Student Portal', home: '/student' },
});

/** The URL segment of a role's portal: "admin", "warden", "estate", "supervisor"… */
export const portalOf = (role) => ROLE_META[role]?.home.slice(1) ?? role;

/** API base for the complaint console: admins keep /admin, other managers use the shared /manage API. */
export const consoleApiBase = (role) => (role === ROLES.ADMIN ? '/admin' : '/manage');

export const STAFF_AVAILABILITY = Object.freeze({
  available: { label: 'Available', tone: 'green' },
  busy: { label: 'Busy', tone: 'amber' },
  on_leave: { label: 'On leave', tone: 'gray' },
  off_duty: { label: 'Off duty', tone: 'gray' },
});

/** Where a user should land after signing in. */
export function getPostLoginPath(user, from) {
  if (!user) return '/login';
  if (user.mustChangePassword) return '/change-password';
  const home = ROLE_META[user.role]?.home ?? '/';
  const target = typeof from === 'string' ? from : from?.pathname;
  return target && (target === home || target.startsWith(`${home}/`)) ? target : home;
}
