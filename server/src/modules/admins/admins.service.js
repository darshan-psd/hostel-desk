import * as adminsRepository from './admins.repository.js';

const toAdminDto = (row) => ({
  id: row.id,
  fullName: row.full_name,
  email: row.email,
  mobile: row.mobile,
  adminCode: row.admin_code,
  designation: row.designation,
  isActive: row.is_active,
  lastLoginAt: row.last_login_at,
  createdAt: row.created_at,
});

/** The administrator team that shares the Admin Portal. */
export async function listAdmins() {
  const rows = await adminsRepository.listAdmins();
  return rows.map(toAdminDto);
}
