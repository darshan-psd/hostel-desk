import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarDays,
  Clock,
  DoorOpen,
  GraduationCap,
  Hash,
  IdCard,
  KeyRound,
  Layers,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Tag,
  UserRound,
} from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import DescriptionList from '@/components/ui/DescriptionList.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import { ACADEMIC_ROLES, ROLE_META, STAFF_AVAILABILITY } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { formatAcademicYear, formatDate, formatDateTime } from '@/utils/format.js';
import Button from '@/components/ui/Button.jsx';
import ChangePasswordForm from '../components/ChangePasswordForm.jsx';
import EditMobileModal from '../components/EditMobileModal.jsx';

function roleDetails(user) {
  if (user.student) {
    const { student } = user;
    const room = student.room;
    return {
      title: 'Academic & room details',
      description: 'Your room is linked when you register with the hostel QR code. Contact the hostel office to change it.',
      icon: GraduationCap,
      items: [
        { label: 'Register number', value: student.registerNumber, icon: IdCard },
        { label: 'Department', value: student.department, icon: GraduationCap },
        { label: 'Academic year', value: formatAcademicYear(student.academicYear), icon: CalendarDays },
        { label: 'Section', value: student.section, icon: Layers },
        { label: 'Hostel', value: room ? room.hostel.name : 'Not assigned', icon: Building2 },
        { label: 'Block', value: room?.block.name, icon: Layers },
        { label: 'Room', value: room ? `${room.roomNumber} · ${room.floor.label ?? `Floor ${room.floor.number}`}` : null, icon: DoorOpen },
      ],
    };
  }
  if (user.staff) {
    const { staff } = user;
    const availability = STAFF_AVAILABILITY[staff.availability];
    return {
      title: 'Work assignment',
      description: 'Managed by the hostel office.',
      icon: Briefcase,
      items: [
        { label: 'Staff ID', value: staff.staffCode, icon: IdCard },
        { label: 'Maintenance category', value: staff.category?.name ?? 'General', icon: Tag },
        { label: 'Department', value: staff.department, icon: Briefcase },
        {
          label: 'Availability',
          value: availability ? <Badge tone={availability.tone} dot>{availability.label}</Badge> : staff.availability,
          icon: Clock,
        },
        { label: 'Assigned hostel', value: staff.hostel?.name ?? 'All hostels', icon: Building2 },
        { label: 'Assigned block', value: staff.block?.name ?? 'All blocks', icon: MapPin },
      ],
    };
  }
  if (ACADEMIC_ROLES.includes(user.role)) {
    return {
      title: 'Faculty details',
      description: 'The students you approve outpasses for are set by the administrator.',
      icon: BadgeCheck,
      items: [
        { label: 'Employee ID', value: user.management?.employeeCode, icon: Hash },
        { label: 'Designation', value: user.management?.designation, icon: Briefcase },
      ],
    };
  }
  if (user.management) {
    const { management } = user;
    const hostels = management.hostels.map((scope) => (scope.blockName ? `${scope.hostelName} · ${scope.blockName}` : scope.hostelName));
    const departments = management.departments.map((department) => department.name);
    const everything = user.role === 'estate_manager' && !hostels.length && !departments.length;
    return {
      title: 'Role and responsibilities',
      description: 'Your scope is set by the hostel coordinator. You see complaints only within it.',
      icon: BadgeCheck,
      items: [
        { label: 'Employee ID', value: management.employeeCode, icon: Hash },
        { label: 'Designation', value: management.designation, icon: Briefcase },
        ...(user.role === 'supervisor' ? [] : [{ label: 'Hostels', value: hostels.length ? hostels.join(', ') : everything ? 'All hostels' : 'None assigned yet', icon: Building2 }]),
        ...(user.role === 'warden' ? [] : [{ label: 'Departments', value: departments.length ? departments.join(', ') : everything ? 'All departments' : 'None assigned yet', icon: Layers }]),
      ],
    };
  }
  if (user.admin) {
    return {
      title: 'Administrator details',
      description: 'All administrators share the same Admin Portal and data.',
      icon: BadgeCheck,
      items: [
        { label: 'Admin ID', value: user.admin.adminCode, icon: Hash },
        { label: 'Designation', value: user.admin.designation, icon: Briefcase },
      ],
    };
  }
  return null;
}

export default function ProfilePage() {
  useDocumentTitle('My profile');
  const { user, refreshUser } = useAuth();
  const [editingMobile, setEditingMobile] = useState(false);

  // Pick up changes made elsewhere (e.g. by an admin) since sign-in.
  useEffect(() => {
    refreshUser().catch(() => {});
  }, [refreshUser]);

  const details = roleDetails(user);
  const meta = ROLE_META[user.role];

  return (
    <>
      <PageHeader title="My profile" description="Your account details and sign-in security." />

      <Card className="mb-6">
        <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar name={user.fullName} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-bold text-slate-900">{user.fullName}</h2>
              <Badge tone="brand">{meta.label}</Badge>
              {user.isActive ? <Badge tone="green" dot>Active</Badge> : <Badge tone="gray" dot>Inactive</Badge>}
            </div>
            <p className="mt-1 truncate text-sm text-slate-500">{user.email}</p>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader
              title="Account"
              description="Contact details used for sign-in and notifications."
              icon={UserRound}
              action={
                user.role === 'student' ? (
                  <Button variant="secondary" size="sm" leftIcon={Pencil} onClick={() => setEditingMobile(true)}>
                    Edit mobile
                  </Button>
                ) : null
              }
            />
            <CardBody>
              <DescriptionList
                items={[
                  { label: 'Full name', value: user.fullName, icon: UserRound },
                  { label: 'Email', value: user.email, icon: Mail },
                  { label: 'Mobile', value: user.mobile ?? 'Not provided', icon: Phone },
                  { label: 'Member since', value: formatDate(user.createdAt), icon: CalendarDays },
                  { label: 'Last sign-in', value: formatDateTime(user.lastLoginAt), icon: Clock, span: 2 },
                ]}
              />
            </CardBody>
          </Card>

          {details && (
            <Card>
              <CardHeader title={details.title} description={details.description} icon={details.icon} />
              <CardBody>
                <DescriptionList items={details.items} />
              </CardBody>
            </Card>
          )}
        </div>

        <Card className="h-fit lg:col-span-2">
          <CardHeader title="Change password" description="Changing it signs you out on other devices." icon={KeyRound} />
          <CardBody>
            <ChangePasswordForm />
          </CardBody>
        </Card>
      </div>

      {user.role === 'student' && (
        <EditMobileModal
          key={editingMobile ? 'open' : 'closed'}
          open={editingMobile}
          onClose={() => setEditingMobile(false)}
          currentMobile={user.mobile}
        />
      )}
    </>
  );
}
