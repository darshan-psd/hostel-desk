import { pool } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { scopeHostelIds } from '../access/scope.js';
import { listSupervisors } from '../management/management.service.js';
import { getStaffSpecializations } from '../settings/settings.service.js';
import { loadComplaintDetail } from './complaintDetail.js';
import { listComplaints } from './complaints.query.js';
import { toListItem } from './complaints.mapper.js';

/**
 * Complaint console shared by every management role (admin, warden, estate
 * manager, supervisor). The caller's scope is always applied on the server.
 */
export async function listAdminComplaints(query, scope = { all: true }) {
  const page = pagination(query, 20);
  const { rows, total } = await listComplaints({
    scope: { access: scope },
    filters: query,
    sort: query.sort ?? 'newest',
    limit: page.pageSize,
    offset: page.offset,
  });
  return { items: rows.map(toListItem), meta: pageMeta(page, total) };
}

export function getAdminComplaint(actor, complaintId) {
  return loadComplaintDetail(complaintId, actor);
}

/** Options for complaint filters and the forward / assign dialogs, limited to the caller's scope. */
export async function getComplaintLookups(scope = { all: true }) {
  const hostelIds = scopeHostelIds(scope);
  // Supervisors may assign staff from the departments they supervise, and general staff who belong to none.
  const staffDepartments = scope.role === ROLES.SUPERVISOR ? scope.departmentIds : null;
  const [categories, problems, hostels, blocks, staff, departments, states, supervisors, staffSpecializations] = await Promise.all([
    pool.query(
      `SELECT c.id, c.name, c.icon, c.is_active, c.department_id, c.requires_state_classification
         FROM complaint_categories c WHERE c.deleted_at IS NULL ORDER BY c.display_order, c.id`,
    ),
    pool.query('SELECT id, category_id, title, is_active FROM predefined_problems WHERE deleted_at IS NULL ORDER BY display_order, id'),
    pool.query(
      `SELECT id, name, code, is_active FROM hostels WHERE deleted_at IS NULL AND ($1::int[] IS NULL OR id = ANY($1::int[])) ORDER BY name`,
      [hostelIds],
    ),
    pool.query(
      `SELECT id, hostel_id, name, code, is_active FROM blocks WHERE deleted_at IS NULL AND ($1::int[] IS NULL OR hostel_id = ANY($1::int[])) ORDER BY name`,
      [hostelIds],
    ),
    pool.query(
      `SELECT u.id, u.full_name, ms.staff_code, ms.availability, ms.category_id, sc.name AS category_name,
              ms.hostel_id, h.name AS hostel_name, ms.department_id, d.name AS department_name, ms.specialization,
              (SELECT count(*) FROM complaint_assignments a JOIN complaints c ON c.id = a.complaint_id
                WHERE a.staff_id = u.id AND a.ended_at IS NULL
                  AND c.status IN ('assigned', 'accepted', 'in_progress')) AS open_assignments
         FROM maintenance_staff ms
         JOIN users u ON u.id = ms.user_id
         LEFT JOIN complaint_categories sc ON sc.id = ms.category_id
         LEFT JOIN hostels h ON h.id = ms.hostel_id
         LEFT JOIN departments d ON d.id = ms.department_id
        WHERE u.is_active AND u.deleted_at IS NULL
          AND ($1::int[] IS NULL OR ms.department_id IS NULL OR ms.department_id = ANY($1::int[]))
        ORDER BY u.full_name`,
      [staffDepartments],
    ),
    pool.query(`SELECT id, name, code, kind, is_maintenance, is_active, default_supervisor_id FROM departments WHERE deleted_at IS NULL ORDER BY name`),
    pool.query(`SELECT id, code, name, is_active FROM state_classifications WHERE deleted_at IS NULL ORDER BY display_order, name`),
    listSupervisors(),
    getStaffSpecializations(),
  ]);

  return {
    categories: categories.rows.map((row) => ({
      id: row.id,
      name: row.name,
      icon: row.icon,
      isActive: row.is_active,
      departmentId: row.department_id,
      requiresStateClassification: row.requires_state_classification,
      problems: problems.rows
        .filter((problem) => problem.category_id === row.id)
        .map((problem) => ({ id: problem.id, title: problem.title, isActive: problem.is_active })),
    })),
    hostels: hostels.rows.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      isActive: row.is_active,
      blocks: blocks.rows
        .filter((block) => block.hostel_id === row.id)
        .map((block) => ({ id: block.id, name: block.name, code: block.code, isActive: block.is_active })),
    })),
    staff: staff.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      staffCode: row.staff_code,
      availability: row.availability,
      specialization: row.specialization,
      category: row.category_id ? { id: row.category_id, name: row.category_name } : null,
      hostel: row.hostel_id ? { id: row.hostel_id, name: row.hostel_name } : null,
      department: row.department_id ? { id: row.department_id, name: row.department_name } : null,
      openAssignments: row.open_assignments,
    })),
    departments: departments.rows.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      kind: row.kind,
      isMaintenance: row.is_maintenance,
      isActive: row.is_active,
      defaultSupervisorId: row.default_supervisor_id,
    })),
    stateClassifications: states.rows.map((row) => ({ id: row.id, code: row.code, name: row.name, isActive: row.is_active })),
    supervisors,
    staffSpecializations,
  };
}
