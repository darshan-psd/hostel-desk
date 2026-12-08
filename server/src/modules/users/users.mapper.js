import { ACADEMIC_ROLES, MANAGEMENT_ROLES, ROLES, ROLE_LABELS } from '../../constants/roles.js';

const ref = (id, fields) => (id ? { id, ...fields } : null);

/** Shape a profile row (see users.repository#findProfileById) for API responses. */
export function toUserProfile(row) {
  if (!row) return null;

  const base = {
    id: row.id,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    roleLabel: ROLE_LABELS[row.role],
  };

  if (MANAGEMENT_ROLES.includes(row.role) || ACADEMIC_ROLES.includes(row.role)) {
    return {
      ...base,
      management: {
        employeeCode: row.employee_code,
        designation: row.management_designation,
        hostels: row.scope_hostels ?? [],
        departments: row.scope_departments ?? [],
      },
    };
  }

  switch (row.role) {
    case ROLES.STUDENT:
      return {
        ...base,
        student: {
          registerNumber: row.register_number,
          department: row.student_department,
          academicYear: row.academic_year,
          section: row.section,
          verifiedAt: row.verified_at,
          accountStatus: row.account_status,
          academicStatus: row.academic_status,
          room: row.room_id
            ? {
                id: row.room_id,
                roomNumber: row.room_number,
                floor: { number: row.floor_number, label: row.floor_label },
                block: { id: row.block_id, name: row.block_name, code: row.block_code },
                hostel: { id: row.hostel_id, name: row.hostel_name, code: row.hostel_code },
              }
            : null,
        },
      };
    case ROLES.ADMIN:
      return {
        ...base,
        admin: { adminCode: row.admin_code, designation: row.designation },
      };
    case ROLES.STAFF:
      return {
        ...base,
        staff: {
          staffCode: row.staff_code,
          department: row.staff_department_name ?? row.staff_department,
          availability: row.availability,
          specialization: row.specialization,
          departmentRef: ref(row.staff_department_id, { name: row.staff_department_name }),
          category: ref(row.staff_category_id, { name: row.staff_category_name }),
          hostel: ref(row.staff_hostel_id, { name: row.staff_hostel_name }),
          block: ref(row.staff_block_id, { name: row.staff_block_name }),
        },
      };
    default:
      return base;
  }
}
