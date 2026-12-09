import { lazy } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { ROLES, portalOf } from '@/constants/roles.js';
import ForbiddenPage from '@/features/errors/ForbiddenPage.jsx';
import NotFoundPage from '@/features/errors/NotFoundPage.jsx';
import { adRoutes, adminOutpassRoutes, deanRoutes, hodRoutes, mentorRoutes, studentOutpassRoutes, wardenOutpassRoutes } from './outpassRoutes.jsx';
import AuthLayout from '@/layouts/AuthLayout.jsx';
import DashboardLayout from '@/layouts/DashboardLayout.jsx';
import GuestRoute from './GuestRoute.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';
import RootRedirect from './RootRedirect.jsx';

// Route-level code splitting: each portal downloads only what it needs.
const page = (loader) => lazy(loader);

// Auth & shared
const LoginPage = page(() => import('@/features/auth/pages/LoginPage.jsx'));
const ForgotPasswordPage = page(() => import('@/features/auth/pages/ForgotPasswordPage.jsx'));
const ResetPasswordPage = page(() => import('@/features/auth/pages/ResetPasswordPage.jsx'));
const ChangePasswordPage = page(() => import('@/features/auth/pages/ChangePasswordPage.jsx'));
const QrRegisterPage = page(() => import('@/features/registration/pages/QrRegisterPage.jsx'));
const HostelQrRegisterPage = page(() => import('@/features/registration/pages/HostelQrRegisterPage.jsx'));
const ProfilePage = page(() => import('@/features/account/pages/ProfilePage.jsx'));
const NotificationsPage = page(() => import('@/features/notifications/pages/NotificationsPage.jsx'));

// Student
const StudentDashboard = page(() => import('@/features/student/pages/StudentDashboard.jsx'));
const RaiseComplaintPage = page(() => import('@/features/student/pages/RaiseComplaintPage.jsx'));
const ComplaintSubmittedPage = page(() => import('@/features/student/pages/ComplaintSubmittedPage.jsx'));
const MyComplaintsPage = page(() => import('@/features/student/pages/MyComplaintsPage.jsx'));
const StudentComplaintDetailPage = page(() => import('@/features/student/pages/StudentComplaintDetailPage.jsx'));
const TrackComplaintPage = page(() => import('@/features/student/pages/TrackComplaintPage.jsx'));
const StudentFeedbackPage = page(() => import('@/features/student/pages/StudentFeedbackPage.jsx'));

// Admin
const AdminDashboard = page(() => import('@/features/admin/pages/AdminDashboard.jsx'));
const AdminComplaintsPage = page(() => import('@/features/admin/pages/AdminComplaintsPage.jsx'));
const AdminComplaintDetailPage = page(() => import('@/features/admin/pages/AdminComplaintDetailPage.jsx'));
const CategoriesPage = page(() => import('@/features/admin/pages/CategoriesPage.jsx'));
const StaffListPage = page(() => import('@/features/admin/pages/StaffListPage.jsx'));
const StaffDetailPage = page(() => import('@/features/admin/pages/StaffDetailPage.jsx'));
const HostelsPage = page(() => import('@/features/admin/pages/HostelsPage.jsx'));
const HostelDetailPage = page(() => import('@/features/admin/pages/HostelDetailPage.jsx'));
const RoomsPage = page(() => import('@/features/admin/pages/RoomsPage.jsx'));
const RoomDetailPage = page(() => import('@/features/admin/pages/RoomDetailPage.jsx'));
const StudentsPage = page(() => import('@/features/admin/pages/StudentsPage.jsx'));
const StudentDetailPage = page(() => import('@/features/admin/pages/StudentDetailPage.jsx'));
const RosterStudentPage = page(() => import('@/features/admin/pages/RosterStudentPage.jsx'));
const StudentImportPage = page(() => import('@/features/admin/pages/StudentImportPage.jsx'));
const StudentImportHistoryPage = page(() => import('@/features/admin/pages/StudentImportHistoryPage.jsx'));
const StudentAnalyticsPage = page(() => import('@/features/reports/pages/StudentAnalyticsPage.jsx'));
const QrCodesPage = page(() => import('@/features/admin/pages/QrCodesPage.jsx'));
const AdminFeedbackPage = page(() => import('@/features/admin/pages/AdminFeedbackPage.jsx'));
const ReportsPage = page(() => import('@/features/admin/pages/ReportsPage.jsx'));
const AuditLogsPage = page(() => import('@/features/admin/pages/AuditLogsPage.jsx'));
const SettingsPage = page(() => import('@/features/admin/pages/SettingsPage.jsx'));
const UsersPage = page(() => import('@/features/admin/pages/UsersPage.jsx'));
const DepartmentsPage = page(() => import('@/features/admin/pages/DepartmentsPage.jsx'));
const MonthlyReportsPage = page(() => import('@/features/admin/pages/MonthlyReportsPage.jsx'));
const EmailOutboxPage = page(() => import('@/features/admin/pages/EmailOutboxPage.jsx'));
const DeactivationRequestsPage = page(() => import('@/features/admin/pages/DeactivationRequestsPage.jsx'));
const LoginActivityPage = page(() => import('@/features/admin/pages/LoginActivityPage.jsx'));

// Reports & Analytics (shared by admin, warden, estate manager, supervisor; staff: own performance)
const AnalyticsDashboardPage = page(() => import('@/features/reports/pages/AnalyticsDashboardPage.jsx'));
const ComplaintReportsPage = page(() => import('@/features/reports/pages/ComplaintReportsPage.jsx'));
const HostelPerformancePage = page(() => import('@/features/reports/pages/HostelPerformancePage.jsx'));
const MaintenanceReportsPage = page(() => import('@/features/reports/pages/MaintenanceReportsPage.jsx'));
const StaffPerformancePage = page(() => import('@/features/reports/pages/StaffPerformancePage.jsx'));
const FeedbackReportsPage = page(() => import('@/features/reports/pages/FeedbackReportsPage.jsx'));
const ReportHistoryPage = page(() => import('@/features/reports/pages/ReportHistoryPage.jsx'));
const EmailReportSettingsPage = page(() => import('@/features/reports/pages/EmailReportSettingsPage.jsx'));
const analyticsRoutes = [
  { path: 'analytics', element: <AnalyticsDashboardPage /> },
  { path: 'analytics/complaints', element: <ComplaintReportsPage /> },
  { path: 'analytics/hostels', element: <HostelPerformancePage /> },
  { path: 'analytics/maintenance', element: <MaintenanceReportsPage /> },
  { path: 'analytics/staff', element: <StaffPerformancePage /> },
  { path: 'analytics/feedback', element: <FeedbackReportsPage /> },
  { path: 'analytics/history', element: <ReportHistoryPage /> },
];

// Warden / Estate Manager / Supervisor (shared complaint console, scoped by the server)
const ManageDashboard = page(() => import('@/features/manage/pages/ManageDashboard.jsx'));

// Staff
const StaffDashboard = page(() => import('@/features/staff/pages/StaffDashboard.jsx'));
const StaffComplaintsPage = page(() => import('@/features/staff/pages/StaffComplaintsPage.jsx'));
const StaffComplaintDetailPage = page(() => import('@/features/staff/pages/StaffComplaintDetailPage.jsx'));

const portal = (role, children) => ({
  path: portalOf(role),
  element: <ProtectedRoute roles={[role]} />,
  children: [{ element: <DashboardLayout role={role} />, children }],
});

export const router = createBrowserRouter([
  { path: '/', element: <RootRedirect /> },

  // Signed-out pages
  {
    element: <GuestRoute />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
    ],
  },

  // Reachable whether or not signed in (the link arrives by email)
  { element: <AuthLayout />, children: [{ path: 'reset-password', element: <ResetPasswordPage /> }] },

  // QR code landing pages: registration, or room linking for signed-in students.
  // Hostel codes (/register/h) let the student choose floor and room; room codes (/register/r) fix the room.
  {
    element: <AuthLayout wide />,
    children: [
      { path: 'register/h/:token', element: <HostelQrRegisterPage /> },
      { path: 'register/r/:token', element: <QrRegisterPage /> },
    ],
  },

  // First sign-in with a temporary password
  {
    element: <ProtectedRoute allowPasswordChange />,
    children: [{ element: <AuthLayout />, children: [{ path: 'change-password', element: <ChangePasswordPage /> }] }],
  },

  portal(ROLES.STUDENT, [
    { index: true, element: <StudentDashboard /> },
    { path: 'complaints', element: <MyComplaintsPage /> },
    { path: 'complaints/new', element: <RaiseComplaintPage /> },
    { path: 'complaints/:id', element: <StudentComplaintDetailPage /> },
    { path: 'complaints/:id/submitted', element: <ComplaintSubmittedPage /> },
    { path: 'track', element: <TrackComplaintPage /> },
    { path: 'history', element: <MyComplaintsPage history /> },
    { path: 'feedback', element: <StudentFeedbackPage /> },
    ...studentOutpassRoutes,
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  portal(ROLES.ADMIN, [
    { index: true, element: <AdminDashboard /> },
    { path: 'complaints', element: <AdminComplaintsPage /> },
    { path: 'complaints/:id', element: <AdminComplaintDetailPage /> },
    { path: 'staff', element: <StaffListPage /> },
    { path: 'staff/:id', element: <StaffDetailPage /> },
    { path: 'students', element: <StudentsPage /> },
    { path: 'students/import', element: <StudentImportPage /> },
    { path: 'students/imports', element: <StudentImportHistoryPage /> },
    { path: 'students/imports/:id', element: <StudentImportPage /> },
    { path: 'students/roster/:id', element: <RosterStudentPage /> },
    { path: 'students/:id', element: <StudentDetailPage /> },
    { path: 'hostels', element: <HostelsPage /> },
    { path: 'hostels/:id', element: <HostelDetailPage /> },
    { path: 'rooms', element: <RoomsPage /> },
    { path: 'rooms/:id', element: <RoomDetailPage /> },
    { path: 'qr-codes', element: <QrCodesPage /> },
    { path: 'categories', element: <CategoriesPage /> },
    { path: 'feedback', element: <AdminFeedbackPage /> },
    { path: 'reports', element: <ReportsPage /> },
    { path: 'audit-logs', element: <AuditLogsPage /> },
    { path: 'settings', element: <SettingsPage /> },
    { path: 'users', element: <UsersPage /> },
    { path: 'departments', element: <DepartmentsPage /> },
    { path: 'monthly-reports', element: <MonthlyReportsPage /> },
    { path: 'email-outbox', element: <EmailOutboxPage /> },
    { path: 'deactivation-requests', element: <DeactivationRequestsPage /> },
    { path: 'login-activity', element: <LoginActivityPage /> },
    ...adminOutpassRoutes,
    ...analyticsRoutes,
    { path: 'analytics/students', element: <StudentAnalyticsPage /> },
    { path: 'analytics/email-settings', element: <EmailReportSettingsPage /> },
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  portal(ROLES.WARDEN, [
    { index: true, element: <ManageDashboard /> },
    ...analyticsRoutes,
    { path: 'analytics/students', element: <StudentAnalyticsPage /> },
    { path: 'complaints', element: <AdminComplaintsPage /> },
    { path: 'complaints/:id', element: <AdminComplaintDetailPage /> },
    { path: 'students', element: <StudentsPage /> },
    { path: 'students/:id', element: <StudentDetailPage /> },
    ...wardenOutpassRoutes,
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  portal(ROLES.ESTATE_MANAGER, [
    { index: true, element: <ManageDashboard /> },
    ...analyticsRoutes,
    { path: 'complaints', element: <AdminComplaintsPage /> },
    { path: 'complaints/:id', element: <AdminComplaintDetailPage /> },
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  portal(ROLES.SUPERVISOR, [
    { index: true, element: <ManageDashboard /> },
    ...analyticsRoutes,
    { path: 'complaints', element: <AdminComplaintsPage /> },
    { path: 'complaints/:id', element: <AdminComplaintDetailPage /> },
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  // Outpass approvers (no access to complaints)
  ...[[ROLES.MENTOR, mentorRoutes], [ROLES.HOD, hodRoutes], [ROLES.AD, adRoutes], [ROLES.DEAN, deanRoutes]].map(([role, routes]) =>
    portal(role, [...routes, { path: 'notifications', element: <NotificationsPage /> }, { path: 'profile', element: <ProfilePage /> }]),
  ),

  portal(ROLES.STAFF, [
    { index: true, element: <StaffDashboard /> },
    { path: 'assigned', element: <StaffComplaintsPage view="assigned" /> },
    { path: 'in-progress', element: <StaffComplaintsPage view="in_progress" /> },
    { path: 'completed', element: <StaffComplaintsPage view="completed" /> },
    { path: 'analytics/staff', element: <StaffPerformancePage /> },
    { path: 'complaints/:id', element: <StaffComplaintDetailPage /> },
    { path: 'notifications', element: <NotificationsPage /> },
    { path: 'profile', element: <ProfilePage /> },
  ]),

  { path: '403', element: <ForbiddenPage /> },
  { path: '*', element: <NotFoundPage /> },
]);
