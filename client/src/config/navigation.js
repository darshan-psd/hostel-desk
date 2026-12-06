import {
  BarChart3,
  Building,
  FileClock,
  MailCheck,
  Smile,
  Users,
  Wrench,
  ClipboardMinus,
  Bell,
  CalendarRange,
  KeyRound,
  Mails,
  Network,
  UserMinus,
  UserRoundSearch,
  UsersRound,
  Building2,
  ChartColumn,
  CircleCheckBig,
  ClipboardList,
  ClipboardPlus,
  DoorOpen,
  GraduationCap,
  Hammer,
  HardHat,
  History,
  Inbox,
  LayoutDashboard,
  MessageSquareHeart,
  QrCode,
  Route,
  ScrollText,
  Settings,
  Tags,
  UserRound,
} from 'lucide-react';

/**
 * Sidebar navigation per portal (matches the brief's sidebar for each role).
 * @type {Record<string, Array<{ title?: string, items: Array<{ label: string, to: string, icon: any, end?: boolean }> }>>}
 */
/** "Reports & Analytics" section (admin also gets Email Report Settings). */
function reportsNav(home, { admin = false, students = false } = {}) {
  const base = `${home}/analytics`;
  return {
    title: 'Reports & Analytics',
    items: [
      { label: 'Analytics Dashboard', to: base, icon: BarChart3, end: true },
      { label: 'Complaint Reports', to: `${base}/complaints`, icon: ClipboardMinus },
      { label: 'Hostel Performance', to: `${base}/hostels`, icon: Building },
      { label: 'Maintenance Reports', to: `${base}/maintenance`, icon: Wrench },
      { label: 'Staff Performance', to: `${base}/staff`, icon: Users },
      { label: 'Student Feedback', to: `${base}/feedback`, icon: Smile },
      ...(students ? [{ label: 'Student Analytics', to: `${base}/students`, icon: GraduationCap }] : []),
      { label: 'Report History', to: `${base}/history`, icon: FileClock },
      ...(admin ? [{ label: 'Email Report Settings', to: `${base}/email-settings`, icon: MailCheck }] : []),
    ],
  };
}

/** Sidebar for the scoped console roles (warden, estate manager, supervisor). */
function consoleNav(home, extra = []) {
  return [
    {
      items: [
        { label: 'Dashboard', to: home, icon: LayoutDashboard, end: true },
        { label: 'Complaints', to: `${home}/complaints`, icon: ClipboardList },
      ],
    },
    ...extra,
    reportsNav(home, { students: home === '/warden' }),
    {
      title: 'Account',
      items: [
        { label: 'Notifications', to: `${home}/notifications`, icon: Bell },
        { label: 'My Profile', to: `${home}/profile`, icon: UserRound },
      ],
    },
  ];
}

export const NAVIGATION = {
  student: [
    { items: [{ label: 'Dashboard', to: '/student', icon: LayoutDashboard, end: true }] },
    {
      title: 'Complaints',
      items: [
        { label: 'Raise Complaint', to: '/student/complaints/new', icon: ClipboardPlus, end: true },
        { label: 'My Complaints', to: '/student/complaints', icon: ClipboardList, end: true },
        { label: 'Track Complaint', to: '/student/track', icon: Route },
        { label: 'Complaint History', to: '/student/history', icon: History },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: 'Notifications', to: '/student/notifications', icon: Bell },
        { label: 'Feedback', to: '/student/feedback', icon: MessageSquareHeart },
        { label: 'My Profile', to: '/student/profile', icon: UserRound },
      ],
    },
  ],
  admin: [
    {
      items: [
        { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
        { label: 'Complaints', to: '/admin/complaints', icon: ClipboardList },
        { label: 'Reports', to: '/admin/reports', icon: ChartColumn },
        { label: 'Monthly Reports', to: '/admin/monthly-reports', icon: CalendarRange },
      ],
    },
    reportsNav('/admin', { admin: true, students: true }),
    {
      title: 'People',
      items: [
        { label: 'Management Users', to: '/admin/users', icon: UsersRound },
        { label: 'Maintenance Staff', to: '/admin/staff', icon: HardHat },
        { label: 'Students', to: '/admin/students', icon: GraduationCap },
        { label: 'Deactivation Requests', to: '/admin/deactivation-requests', icon: UserMinus },
        { label: 'Complaint Limits', to: '/admin/complaint-limits', icon: UserRoundSearch },
      ],
    },
    {
      title: 'Setup',
      items: [
        { label: 'Hostels', to: '/admin/hostels', icon: Building2 },
        { label: 'Rooms', to: '/admin/rooms', icon: DoorOpen },
        { label: 'QR Codes', to: '/admin/qr-codes', icon: QrCode },
        { label: 'Categories', to: '/admin/categories', icon: Tags },
        { label: 'Departments', to: '/admin/departments', icon: Network },
      ],
    },
    {
      title: 'Insights',
      items: [
        { label: 'Feedback', to: '/admin/feedback', icon: MessageSquareHeart },
        { label: 'Email Outbox', to: '/admin/email-outbox', icon: Mails },
        { label: 'Login Activity', to: '/admin/login-activity', icon: KeyRound },
        { label: 'Audit Log', to: '/admin/audit-logs', icon: ScrollText },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: 'Notifications', to: '/admin/notifications', icon: Bell },
        { label: 'Settings', to: '/admin/settings', icon: Settings },
        { label: 'My Profile', to: '/admin/profile', icon: UserRound },
      ],
    },
  ],
  warden: consoleNav('/warden', [
    {
      title: 'Hostel',
      items: [
        { label: 'Students', to: '/warden/students', icon: GraduationCap },
        { label: 'Complaint Limits', to: '/warden/complaint-limits', icon: UserRoundSearch },
      ],
    },
  ]),
  estate_manager: consoleNav('/estate'),
  supervisor: consoleNav('/supervisor'),
  staff: [
    { items: [{ label: 'Dashboard', to: '/staff', icon: LayoutDashboard, end: true }] },
    {
      title: 'Work',
      items: [
        { label: 'My Assigned Complaints', to: '/staff/assigned', icon: Inbox },
        { label: 'In Progress', to: '/staff/in-progress', icon: Hammer },
        { label: 'Completed Work', to: '/staff/completed', icon: CircleCheckBig },
        { label: 'My Performance', to: '/staff/analytics/staff', icon: BarChart3 },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: 'Notifications', to: '/staff/notifications', icon: Bell },
        { label: 'Profile', to: '/staff/profile', icon: UserRound },
      ],
    },
  ],
};
