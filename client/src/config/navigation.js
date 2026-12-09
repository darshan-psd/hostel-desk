import {
  Award,
  CalendarDays,
  Siren,
  BadgeCheck,
  BarChart3,
  BellRing,
  CircleX,
  Clock,
  FileCheck2,
  Forward,
  Hourglass,
  ShieldCheck,
  Ticket,
  TicketCheck,
  TicketX,
  TicketPlus,
  UserCog,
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
function consoleNav(home, extra = [], { complaintsLabel = 'Complaints' } = {}) {
  return [
    {
      items: [
        { label: 'Dashboard', to: home, icon: LayoutDashboard, end: true },
        { label: complaintsLabel, to: `${home}/complaints`, icon: ClipboardList },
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

/** Sidebar of an outpass approver (mentor, HOD, dean). */
function approverNav(home, { students, pending, forwarded, approved = 'Approved', rejected = 'Rejected', reports = 'Reports', departments = false, analytics = false }) {
  const list = `${home}/outpasses`;
  return [
    {
      items: [
        { label: 'Dashboard', to: home, icon: LayoutDashboard, end: true },
        ...(departments ? [{ label: 'All Departments', to: `${home}/departments`, icon: Building2 }] : []),
        { label: students, to: `${home}/students`, icon: GraduationCap },
      ],
    },
    {
      title: 'Outpass approvals',
      items: [
        { label: pending, to: `${list}/pending`, icon: Clock },
        { label: 'Emergency Requests', to: `${list}/emergency`, icon: Siren },
        { label: approved, to: `${list}/approved`, icon: CircleCheckBig },
        { label: rejected, to: `${list}/rejected`, icon: CircleX },
        ...(forwarded ? [{ label: forwarded, to: `${list}/forwarded`, icon: Forward }] : []),
        { label: 'Approval History', to: `${list}/history`, icon: History },
        { label: reports, to: `${home}/outpass-reports`, icon: ClipboardMinus },
        ...(analytics ? [{ label: 'Analytics', to: `${home}/outpass-analytics`, icon: BarChart3 }] : []),
      ],
    },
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
      title: 'Outpass',
      items: [
        { label: 'Outpass Dashboard', to: '/student/outpass', icon: Ticket, end: true },
        { label: 'Apply Outpass', to: '/student/outpasses/new', icon: TicketPlus },
        { label: 'My Applications', to: '/student/outpasses', icon: ClipboardList, end: true },
        { label: 'Approval Tracking', to: '/student/outpasses/tracking', icon: Route },
        { label: 'Approved Outpasses', to: '/student/outpasses/approved', icon: BadgeCheck },
        { label: 'Generate Outpass', to: '/student/outpasses/generate', icon: FileCheck2 },
        { label: 'Outpass History', to: '/student/outpasses/history', icon: History },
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
      title: 'Outpass Management',
      items: [
        { label: 'Outpass Dashboard', to: '/admin/outpass', icon: Ticket, end: true },
        { label: 'All Applications', to: '/admin/outpasses', icon: ClipboardList, end: true },
        { label: 'Pending Mentor Approval', to: '/admin/outpasses/pending-mentor', icon: Clock },
        { label: 'Pending HOD Approval', to: '/admin/outpasses/pending-hod', icon: Hourglass },
        { label: 'Pending AD Approval', to: '/admin/outpasses/pending-ad', icon: Hourglass },
        { label: 'Pending Dean Approval', to: '/admin/outpasses/pending-dean', icon: Hourglass },
        { label: 'Pending Emergency', to: '/admin/outpasses/pending-emergency', icon: Siren },
        { label: 'Pending Warden Approval', to: '/admin/outpasses/pending-warden', icon: Hourglass },
        { label: 'Approved Outpasses', to: '/admin/outpasses/approved', icon: CircleCheckBig },
        { label: 'Rejected Applications', to: '/admin/outpasses/rejected', icon: CircleX },
        { label: 'Generated Outpasses', to: '/admin/outpasses/generated', icon: FileCheck2 },
        { label: 'Warden Notifications', to: '/admin/outpasses/warden-notifications', icon: BellRing },
        { label: 'Outpass Policies', to: '/admin/outpass-policies', icon: ShieldCheck },
        { label: 'University Calendar', to: '/admin/university-calendar', icon: CalendarDays },
        { label: 'Outpass Reports', to: '/admin/outpass-reports', icon: ChartColumn },
        { label: 'Audit History', to: '/admin/outpass-audit', icon: ScrollText },
      ],
    },
    {
      title: 'Faculty Management',
      items: [
        { label: 'Mentors', to: '/admin/faculty/mentors', icon: UserRound },
        { label: 'Heads of Department', to: '/admin/faculty/hods', icon: UsersRound },
        { label: 'ADs (Associate Deans)', to: '/admin/faculty/ads', icon: Award },
        { label: 'Deans', to: '/admin/faculty/deans', icon: BadgeCheck },
        { label: 'Hostel Wardens', to: '/admin/faculty/wardens', icon: Building2 },
        { label: 'Faculty Assignments', to: '/admin/outpass-assignments', icon: UserCog },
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
      title: 'Warden Portal',
      items: [
        { label: 'Warden Dashboard', to: '/warden/outpass', icon: Ticket, end: true },
        { label: 'Student Management', to: '/warden/students', icon: GraduationCap },
        { label: 'Outpass Requests', to: '/warden/outpasses/pending', icon: ClipboardList },
        { label: 'Emergency Requests', to: '/warden/outpasses/emergency', icon: Siren },
        { label: 'Approved Outpasses', to: '/warden/outpasses/approved', icon: TicketCheck },
        { label: 'Rejected Outpasses', to: '/warden/outpasses/rejected', icon: TicketX },
        { label: 'Student Outpass History', to: '/warden/outpasses/students', icon: History },
        { label: 'Outpass Reports', to: '/warden/outpass-reports', icon: ClipboardMinus },
      ],
    },
  ], { complaintsLabel: 'Hostel Complaints' }),
  mentor: approverNav('/mentor', { students: 'Assigned Students', pending: 'Pending Approvals' }),
  hod: approverNav('/hod', { students: 'Department Students', pending: 'Pending HOD Approvals', forwarded: 'Forwarded to AD' }),
  ad: approverNav('/ad', { students: 'School Students', pending: 'Pending AD Approvals', forwarded: 'Forwarded Onward' }),
  dean: approverNav('/dean', {
    students: 'Students', pending: 'Pending Final Approvals', approved: 'Approved Outpasses', rejected: 'Rejected Applications', reports: 'Department Reports', departments: true, analytics: true,
  }),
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
