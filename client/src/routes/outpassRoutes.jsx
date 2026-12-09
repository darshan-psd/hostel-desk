import { lazy } from 'react';

/** Outpass pages of each portal. Every page is its own chunk. */
const page = (loader) => lazy(loader);
const OutpassDashboardPage = page(() => import('@/features/outpass/pages/OutpassDashboardPage.jsx'));
const OutpassListPage = page(() => import('@/features/outpass/pages/OutpassListPage.jsx'));
const OutpassDetailPage = page(() => import('@/features/outpass/pages/OutpassDetailPage.jsx'));
const OutpassStudentsPage = page(() => import('@/features/outpass/pages/OutpassStudentsPage.jsx'));
const OutpassReportsPage = page(() => import('@/features/outpass/pages/OutpassReportsPage.jsx'));
const OutpassAnalyticsPage = page(() => import('@/features/outpass/pages/OutpassAnalyticsPage.jsx'));
const DeanDepartmentsPage = page(() => import('@/features/outpass/pages/DeanDepartmentsPage.jsx'));
const ApplyOutpassPage = page(() => import('@/features/outpass/pages/ApplyOutpassPage.jsx'));
const TrackOutpassPage = page(() => import('@/features/outpass/pages/TrackOutpassPage.jsx'));
const GenerateOutpassPage = page(() => import('@/features/outpass/pages/GenerateOutpassPage.jsx'));
const WardenNoticesPage = page(() => import('@/features/outpass/pages/WardenNoticesPage.jsx'));
const OutpassAdminDashboard = page(() => import('@/features/outpass/admin/OutpassAdminDashboard.jsx'));
const AssignmentsPage = page(() => import('@/features/outpass/admin/AssignmentsPage.jsx'));
const OutpassPoliciesPage = page(() => import('@/features/outpass/admin/OutpassPoliciesPage.jsx'));
const OutpassSchedulesPage = page(() => import('@/features/outpass/admin/OutpassSchedulesPage.jsx'));
const OutpassAuditPage = page(() => import('@/features/outpass/admin/OutpassAuditPage.jsx'));
const UniversityCalendarPage = page(() => import('@/features/outpass/admin/UniversityCalendarPage.jsx'));
const UsersPage = page(() => import('@/features/admin/pages/UsersPage.jsx'));

const list = (path, title, fixed, description, empty) => ({ path: path ? `outpasses/${path}` : 'outpasses', element: <OutpassListPage key={path} title={title} fixed={fixed} description={description} empty={empty} /> });
const detail = { path: 'outpasses/:id', element: <OutpassDetailPage /> };

export const studentOutpassRoutes = [
  { path: 'outpass', element: <OutpassDashboardPage /> },
  { path: 'outpasses/new', element: <ApplyOutpassPage /> },
  { path: 'outpasses/tracking', element: <TrackOutpassPage /> },
  { path: 'outpasses/generate', element: <GenerateOutpassPage /> },
  list('', 'My Applications', undefined, 'Everything you have applied for, and your drafts.', 'You have not applied for an outpass yet'),
  list('approved', 'Approved Outpasses', { view: 'approved' }, 'Approved through their full route, ending with your Hostel Warden.', 'No approved outpasses yet'),
  list('history', 'Outpass History', { view: 'history' }, 'Applications that are decided, cancelled or expired.', 'No finished applications yet'),
  { path: 'outpasses/:id/edit', element: <ApplyOutpassPage /> },
  detail,
];

/** Mentor, HOD, AD and dean portals have the same pages; only the wording and what the server returns differ. */
const approverRoutes = ({ students, pending, forwardedTo, reports }) => [
  { index: true, element: <OutpassDashboardPage /> },
  { path: 'students', element: <OutpassStudentsPage title={students} description="Choose a student to see their outpasses." /> },
  list('', 'All Applications', undefined, 'Every application that has reached you.'),
  list('pending', pending, { view: 'pending' }, 'Emergencies first, then the longest wait.', 'Nothing is waiting for you'),
  list('emergency', 'Emergency Requests', { view: 'emergency' }, 'High-priority requests that reached you.', 'No emergency requests'),
  list('approved', 'Approved', { view: 'approved' }, 'Applications you approved.', 'You have not approved any yet'),
  list('rejected', 'Rejected', { view: 'rejected' }, 'Applications you rejected.', 'You have not rejected any'),
  list('history', 'Approval History', { view: 'history' }, 'Every decision you made.', 'No decisions yet'),
  ...(forwardedTo ? [list('forwarded', `Forwarded to ${forwardedTo}`, { view: 'forwarded' }, 'Approved by you and still waiting for a later approval.', 'Nothing is waiting further on')] : []),
  { path: 'outpass-reports', element: <OutpassReportsPage title={reports} /> },
  detail,
];
export const mentorRoutes = approverRoutes({ students: 'Assigned Students', pending: 'Pending Approvals', forwardedTo: 'HOD', reports: 'Reports' });
export const hodRoutes = approverRoutes({ students: 'Department Students', pending: 'Pending HOD Approvals', forwardedTo: 'AD', reports: 'Reports' });
export const adRoutes = approverRoutes({ students: 'School Students', pending: 'Pending AD Approvals', forwardedTo: 'Dean / Warden', reports: 'Reports' });
export const deanRoutes = [
  ...approverRoutes({ students: 'Students', pending: 'Pending Dean Approvals', forwardedTo: 'Hostel Warden', reports: 'Department Reports' }),
  { path: 'departments', element: <DeanDepartmentsPage /> },
  { path: 'outpass-analytics', element: <OutpassAnalyticsPage /> },
];

/** The warden gives the final approval, and oversees every approved outpass of their hostels. */
export const wardenOutpassRoutes = [
  { path: 'outpass', element: <OutpassDashboardPage /> },
  list('', 'All Outpasses', undefined, 'Applications that reached you, and every approved outpass of your hostels.', 'No outpasses yet'),
  list('pending', 'Outpass Requests', { view: 'pending' }, 'Applications that completed their approval route, waiting for your final decision. Emergencies first.', 'Nothing is waiting for you'),
  list('emergency', 'Emergency Requests', { view: 'emergency' }, 'High-priority requests of your hostels.', 'No emergency requests'),
  list('approved', 'Approved Outpasses', { view: 'approved' }, 'Finally approved outpasses of your hostels, including expired or revoked ones.', 'No approved outpasses yet'),
  list('rejected', 'Rejected Outpasses', { view: 'rejected' }, 'Applications you rejected.', 'You have not rejected any'),
  list('valid', 'Currently Valid Outpasses', { view: 'valid' }, 'Approved outpasses whose return time has not passed yet.', 'No valid outpasses right now'),
  { path: 'outpasses/students', element: <OutpassStudentsPage title="Student Outpass History" description="Choose a student to see their approved outpasses." /> },
  { path: 'outpasses/notifications', element: <WardenNoticesPage /> },
  { path: 'outpass-reports', element: <OutpassReportsPage title="Hostel Reports" initial="hostel" /> },
  detail,
];

const users = (path, role) => ({ path: `faculty/${path}`, element: <UsersPage key={role} role={role} /> });
export const adminOutpassRoutes = [
  { path: 'outpass', element: <OutpassAdminDashboard /> },
  list('', 'All Applications', undefined, 'Every submitted application.'),
  list('pending-mentor', 'Pending Mentor Approval', { status: 'PENDING_MENTOR' }),
  list('pending-hod', 'Pending HOD Approval', { status: 'PENDING_HOD' }),
  list('pending-ad', 'Pending AD Approval', { status: 'PENDING_AD' }),
  list('pending-dean', 'Pending Dean Approval', { status: 'PENDING_DEAN' }),
  list('pending-emergency', 'Pending Emergency Authorization', { status: 'PENDING_EMERGENCY_APPROVAL' }),
  list('pending-warden', 'Pending Warden Approval', { status: 'PENDING_WARDEN' }),
  list('approved', 'Approved Outpasses', { view: 'approved' }, 'Finally approved by the Hostel Warden (or by the Dean, before the warden stage), including those that have expired or were revoked since.'),
  list('rejected', 'Rejected Applications', { view: 'rejected' }),
  list('generated', 'Generated Outpasses', { documentStatus: 'GENERATED' }),
  list('warden-notifications', 'Warden Notifications', { wardenStatus: 'ANY' }, 'Outpasses approved before the warden stage existed, whose warden was informed, with the delivery state.'),
  { path: 'outpass-students', element: <OutpassStudentsPage incomplete title="Students with Missing Approvers" description="They can't submit an outpass until every approver, the department and the room are set." /> },
  { path: 'outpass-assignments', element: <AssignmentsPage /> },
  { path: 'outpass-policies', element: <OutpassPoliciesPage /> },
  { path: 'university-calendar', element: <UniversityCalendarPage /> },
  { path: 'outpass-reports', element: <OutpassReportsPage title="Outpass Reports" initial="monthly" /> },
  { path: 'outpass-schedules', element: <OutpassSchedulesPage /> },
  { path: 'outpass-audit', element: <OutpassAuditPage /> },
  users('mentors', 'mentor'),
  users('hods', 'hod'),
  users('ads', 'ad'),
  users('deans', 'dean'),
  users('wardens', 'warden'),
  detail,
];
