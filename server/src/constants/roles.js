/**
 * The nine roles. Values mirror the `user_role` domain in the database
 * (lowercase); the upper-case keys are the role identifiers used in the brief
 * (ADMIN, WARDEN, ESTATE_MANAGER, SUPERVISOR, STAFF, STUDENT).
 */
export const ROLES = Object.freeze({
  ADMIN: 'admin', // Hostel Coordinator — institution-wide
  WARDEN: 'warden', // assigned hostels / blocks
  ESTATE_MANAGER: 'estate_manager', // maintenance departments
  SUPERVISOR: 'supervisor', // complaints assigned to them; assigns staff
  STAFF: 'staff', // assigned work only
  STUDENT: 'student', // own complaints and outpasses only
  // Outpass approvers (DSU GatePass). They have no access to complaints.
  MENTOR: 'mentor', // assigned students
  HOD: 'hod', // assigned departments
  AD: 'ad', // Associate Dean: assigned schools, or the whole university
  DEAN: 'dean', // assigned schools, or the whole university
});

export const ALL_ROLES = Object.freeze(Object.values(ROLES));

/** Roles stored in the management_staff table. */
export const MANAGEMENT_ROLES = Object.freeze([ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR]);

/** Outpass approvers, in approval order. Also stored in management_staff, but never part of the complaint console. */
export const ACADEMIC_ROLES = Object.freeze([ROLES.MENTOR, ROLES.HOD, ROLES.AD, ROLES.DEAN]);

/** Roles that can use the shared management console (/api/manage). */
export const CONSOLE_ROLES = Object.freeze([ROLES.ADMIN, ...MANAGEMENT_ROLES]);

export const ROLE_LABELS = Object.freeze({
  admin: 'Hostel Coordinator',
  warden: 'Hostel Warden',
  estate_manager: 'Estate Manager',
  supervisor: 'Supervisor',
  staff: 'Staff',
  student: 'Student',
  mentor: 'Mentor',
  hod: 'Head of Department',
  ad: 'AD (Associate Dean)',
  dean: 'Dean',
  system: 'System',
});

/** Staff specializations offered in the staff form (configurable via the "staff.specializations" setting). */
export const DEFAULT_STAFF_SPECIALIZATIONS = Object.freeze([
  'Electrician',
  'Plumber',
  'Carpenter',
  'Housekeeping',
  'Laundry Staff',
  'Food Service Staff',
  'Network Technician',
  'General Maintenance',
]);
