import {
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
