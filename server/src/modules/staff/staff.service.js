import { withTransaction } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { hashPassword } from '../../utils/password.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { generateTempPassword } from '../../utils/tokens.js';
import { recordAdminAction, diff } from '../audit/audit.service.js';
import { revokeUserSessions } from '../auth/auth.repository.js';
import { listComplaints } from '../complaints/complaints.query.js';
import { toListItem } from '../complaints/complaints.mapper.js';
import * as usersRepository from '../users/users.repository.js';
import * as staffRepository from './staff.repository.js';

const UNIQUE = {
  users_email_key: ['email', 'Another account already uses this email address'],
  maintenance_staff_staff_code_key: ['staffCode', 'This staff ID is already in use'],
};

function toStaffDto(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    staffCode: row.staff_code,
    email: row.email,
    mobile: row.mobile,
    department: row.department,
    departmentId: row.department_id,
    specialization: row.specialization,
    availability: row.availability,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    category: row.category_id ? { id: row.category_id, name: row.category_name } : null,
    hostel: row.hostel_id ? { id: row.hostel_id, name: row.hostel_name } : null,
    block: row.block_id ? { id: row.block_id, name: row.block_name } : null,
    workload: {
      open: row.open_count,
      inProgress: row.in_progress_count,
      completed: row.completed_count,
      avgRating: row.avg_rating,
      feedbackCount: row.feedback_count,
    },
  };
}

/** Values compared/stored in the audit log. */
const auditView = (dto) => ({
  fullName: dto.fullName,
  staffCode: dto.staffCode,
  email: dto.email,
  mobile: dto.mobile,
  department: dto.department,
  specialization: dto.specialization,
  availability: dto.availability,
  category: dto.category?.name ?? null,
  hostel: dto.hostel?.name ?? null,
  block: dto.block?.name ?? null,
});

async function assertLocation({ hostelId, blockId }) {
  if (blockId && !hostelId) {
    throw ApiError.validation('Choose the hostel for this block.', { hostelId: 'Choose the hostel this block belongs to' });
  }
  if (blockId && !(await staffRepository.blockBelongsToHostel(blockId, hostelId))) {
    throw ApiError.validation('That block is not in the chosen hostel.', { blockId: 'Choose a block in the selected hostel' });
  }
}

/**
 * The department a staff member belongs to. Supervisors, department counts and
 * analytics all go by it. When none is sent, the current one is kept, or the
 * department responsible for the staff member's category is used.
 */
async function withDepartment(input, currentId, db) {
  if (input.departmentId && input.departmentId !== currentId) {
    const department = await staffRepository.findActiveDepartment(input.departmentId, db);
    if (!department) throw ApiError.validation('Choose an active department.', { departmentId: 'Choose an active department' });
    return { ...input, department: department.name };
  }
  if (input.departmentId !== undefined) return input;
  if (currentId) return { ...input, departmentId: currentId };
  const fallback = input.categoryId ? await staffRepository.findCategoryDepartment(input.categoryId, db) : null;
  return { ...input, departmentId: fallback?.id ?? null, department: input.department ?? fallback?.name ?? null };
}

export async function listStaff(query) {
  const page = pagination(query, 20);
  const { rows, total } = await staffRepository.listStaff({ ...query, limit: page.pageSize, offset: page.offset });
  return { items: rows.map(toStaffDto), meta: pageMeta(page, total) };
}

async function requireStaff(staffId, db) {
  const row = await staffRepository.findStaff(staffId, db);
  if (!row) throw ApiError.notFound('Staff member not found.', 'STAFF_NOT_FOUND');
  return row;
}

export async function getStaffProfile(staffId) {
  const staff = toStaffDto(await requireStaff(staffId));
  const [performance, current, completed] = await Promise.all([
    staffRepository.staffPerformance(staffId),
    listComplaints({ scope: { staffId, staffView: 'active' }, sort: 'priority', limit: 50, offset: 0 }),
    listComplaints({ scope: { staffId, staffView: 'completed' }, sort: 'updated', limit: 20, offset: 0 }),
  ]);
  return {
    ...staff,
    performance: {
      avgResolutionHours: performance.avg_resolution_hours,
      completedLast30Days: performance.completed_last_30_days,
      resolvedCount: performance.resolved_count,
      reopenedCount: performance.reopened_count,
    },
    currentComplaints: current.rows.map(toListItem),
    completedComplaints: completed.rows.map(toListItem),
  };
}

export async function createStaff(actor, input) {
  await assertLocation(input);
  const temporaryPassword = input.password ?? generateTempPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const staffId = await withTransaction(async (db) => {
    try {
      const user = await usersRepository.createUser(
        { role: ROLES.STAFF, fullName: input.fullName, email: input.email, mobile: input.mobile, passwordHash, mustChangePassword: true },
        db,
      );
      await staffRepository.insertStaff({ ...(await withDepartment(input, null, db)), userId: user.id }, db);
      if (!input.isActive) await staffRepository.setActive(user.id, false, db);
      const created = toStaffDto(await staffRepository.findStaff(user.id, db));
      await recordAdminAction(db, actor, {
        action: 'staff.created',
        entityType: 'staff',
        entityId: user.id,
        entityLabel: `${created.fullName} (${created.staffCode})`,
        next: { ...auditView(created), isActive: created.isActive },
      });
      return user.id;
    } catch (err) {
      return rethrowUnique(err, UNIQUE);
    }
  });

  return { staff: toStaffDto(await requireStaff(staffId)), temporaryPassword };
}

export async function updateStaff(actor, staffId, input) {
  await assertLocation(input);
  await withTransaction(async (db) => {
    const before = toStaffDto(await requireStaff(staffId, db));
    try {
      await staffRepository.updateStaff(staffId, await withDepartment(input, before.departmentId, db), db);
    } catch (err) {
      rethrowUnique(err, UNIQUE);
    }
    const after = toStaffDto(await staffRepository.findStaff(staffId, db));
    const changes = diff(auditView(before), auditView(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'staff.updated',
        entityType: 'staff',
        entityId: staffId,
        entityLabel: `${after.fullName} (${after.staffCode})`,
        ...changes,
      });
    }
  });
  return toStaffDto(await requireStaff(staffId));
}

export async function setStaffStatus(actor, staffId, { isActive }) {
  await withTransaction(async (db) => {
    const before = await requireStaff(staffId, db);
    if (before.is_active === isActive) return;
    await staffRepository.setActive(staffId, isActive, db);
    if (!isActive) await revokeUserSessions(staffId, { reason: 'account_deactivated' }, db);
    await recordAdminAction(db, actor, {
      action: isActive ? 'staff.activated' : 'staff.deactivated',
      entityType: 'staff',
      entityId: staffId,
      entityLabel: `${before.full_name} (${before.staff_code})`,
      previous: { isActive: before.is_active },
      next: { isActive },
    });
  });
  return toStaffDto(await requireStaff(staffId));
}

export async function resetStaffPassword(actor, staffId, { password }) {
  const temporaryPassword = password ?? generateTempPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await withTransaction(async (db) => {
    const staff = await requireStaff(staffId, db);
    await usersRepository.updatePassword(staffId, passwordHash, { mustChangePassword: true }, db);
    await revokeUserSessions(staffId, { reason: 'password_reset_by_admin' }, db);
    await recordAdminAction(db, actor, {
      action: 'staff.password_reset',
      entityType: 'staff',
      entityId: staffId,
      entityLabel: `${staff.full_name} (${staff.staff_code})`,
    });
  });
  return { temporaryPassword };
}
