import { pool } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * Data scope for the signed-in user. Every management query is filtered by it
 * on the server, and every action re-checks it against the complaint row:
 *
 *   admin           everything
 *   warden          complaints/students in their assigned hostels (or blocks); none if unassigned
 *   estate_manager  their departments (all when none are set), within their hostels (all when none are set)
 *   supervisor      complaints assigned to them
 *   staff           complaints assigned to them (handled in complaintDetail / complaints.query)
 *   student         their own complaints
 *
 * @typedef {{ role: string, userId: number, all?: boolean,
 *             hostels?: Array<{ hostelId: number, blockId: number|null }>|null,
 *             departmentIds?: number[]|null }} Scope
 */
export async function loadScope(user, db = pool) {
  const base = { role: user.role, userId: user.id };
  if (user.role === ROLES.ADMIN) return { ...base, all: true };
  if (![ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR].includes(user.role)) return base;

  const [hostels, departments] = await Promise.all([
    db.query('SELECT hostel_id, block_id FROM management_hostel_scopes WHERE user_id = $1 ORDER BY hostel_id, block_id', [user.id]),
    db.query('SELECT department_id FROM management_department_scopes WHERE user_id = $1 ORDER BY department_id', [user.id]),
  ]);
  const hostelList = hostels.rows.map((row) => ({ hostelId: row.hostel_id, blockId: row.block_id }));
  const departmentIds = departments.rows.map((row) => row.department_id);

  if (user.role === ROLES.WARDEN) return { ...base, hostels: hostelList, departmentIds: null };
  return {
    ...base,
    hostels: hostelList.length ? hostelList : null,
    departmentIds: departmentIds.length ? departmentIds : null,
  };
}

function hostelCondition(hostels, add, hostelCol, blockCol) {
  if (!hostels.length) return 'FALSE';
  const parts = hostels.map(({ hostelId, blockId }) =>
    blockId ? `(${hostelCol} = ${add(hostelId)} AND ${blockCol} = ${add(blockId)})` : `${hostelCol} = ${add(hostelId)}`,
  );
  return `(${parts.join(' OR ')})`;
}

/**
 * SQL condition restricting complaints (alias c, hostel h, block b) to the scope.
 * Returns null when no restriction applies.
 */
export function complaintScopeSql(scope, add, { complaint = 'c', hostel = 'h.id', block = 'b.id' } = {}) {
  if (!scope || scope.all) return null;
  const parts = [];
  if (scope.role === ROLES.SUPERVISOR) parts.push(`${complaint}.supervisor_id = ${add(scope.userId)}`);
  if (scope.hostels && scope.role !== ROLES.SUPERVISOR) parts.push(hostelCondition(scope.hostels, add, hostel, block));
  if (scope.departmentIds && scope.role === ROLES.ESTATE_MANAGER) {
    parts.push(`${complaint}.department_id = ANY(${add(scope.departmentIds)}::int[])`);
  }
  if (scope.role === ROLES.WARDEN && !scope.hostels) parts.push('FALSE');
  return parts.length ? parts.join(' AND ') : null;
}

/** SQL condition restricting students (hostel h, block b of the current room) to the scope. */
export function studentScopeSql(scope, add, { hostel = 'h.id', block = 'b.id' } = {}) {
  if (!scope || scope.all) return null;
  if (scope.hostels) return hostelCondition(scope.hostels, add, hostel, block);
  if (scope.role === ROLES.WARDEN) return 'FALSE';
  return null;
}

/** Same rule as complaintScopeSql, applied to a loaded complaint row. */
export function complaintInScope(scope, row) {
  if (!scope || scope.all) return true;
  if (scope.role === ROLES.SUPERVISOR) return row.supervisor_id === scope.userId;
  if (scope.role === ROLES.WARDEN && !scope.hostels?.length) return false;
  if (scope.hostels && !scope.hostels.some((h) => h.hostelId === row.hostel_id && (!h.blockId || h.blockId === row.block_id))) {
    return false;
  }
  if (scope.role === ROLES.ESTATE_MANAGER && scope.departmentIds && !scope.departmentIds.includes(row.department_id)) {
    return false;
  }
  return true;
}

/** 404 rather than 403 so ids outside the caller's scope can't be probed. */
export function assertComplaintInScope(scope, row) {
  if (!complaintInScope(scope, row)) throw ApiError.notFound('Complaint not found.', 'COMPLAINT_NOT_FOUND');
}

/** Hostel ids visible to the scope, or null for all. */
export function scopeHostelIds(scope) {
  if (!scope || scope.all || !scope.hostels) return scope?.role === ROLES.WARDEN ? [] : null;
  return [...new Set(scope.hostels.map((h) => h.hostelId))];
}
