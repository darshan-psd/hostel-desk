import {
  Bell,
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
 * @type {Record<'student'|'admin'|'staff', Array<{ title?: string, items: Array<{ label: string, to: string, icon: any, end?: boolean }> }>>}
 */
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
      ],
    },
    {
      title: 'Management',
      items: [
        { label: 'Maintenance Staff', to: '/admin/staff', icon: HardHat },
        { label: 'Students', to: '/admin/students', icon: GraduationCap },
        { label: 'Hostels', to: '/admin/hostels', icon: Building2 },
        { label: 'Rooms', to: '/admin/rooms', icon: DoorOpen },
        { label: 'QR Codes', to: '/admin/qr-codes', icon: QrCode },
        { label: 'Categories', to: '/admin/categories', icon: Tags },
      ],
    },
    {
      title: 'Insights',
      items: [
        { label: 'Feedback', to: '/admin/feedback', icon: MessageSquareHeart },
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
