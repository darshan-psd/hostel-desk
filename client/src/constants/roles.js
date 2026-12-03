export const ROLES = Object.freeze({
  STUDENT: 'student',
  ADMIN: 'admin',
  STAFF: 'staff',
});

export const ROLE_META = Object.freeze({
  student: { label: 'Student', portal: 'Student Portal', home: '/student' },
  admin: { label: 'Administrator', portal: 'Admin Portal', home: '/admin' },
  staff: { label: 'Maintenance Staff', portal: 'Maintenance Portal', home: '/staff' },
});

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
